import {
  ConflictError,
  decodeCursor,
  encodeCursor,
  findContactDetails,
  ForbiddenError,
  internalGet,
  NotFoundError,
  resolveAreas,
  resolvePropertyType,
  sql,
  uuidv7,
  ValidationError,
  type Actor,
  type Em,
  type BlobStore,
  AppError,
} from '@hanu/service-kit';
import { entitlements } from '../billing/index.js';
import { createHash, randomUUID } from 'node:crypto';
import { Value } from 'typebox/value';
import { flagDuplicates } from '../media/media.service.js';
import { syncPublication } from '../moderation/publish.js';
import { ATTRIBUTES, type ListingInput, type MyListing } from './listings.schemas.js';

const PAGE = 50;
const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
const at = (column: string) => `to_char(l.${column} at time zone 'UTC', ${ISO})`;

const VIEW = `l.id, l.status, l.purpose, l.property_type_id as "propertyTypeId", l.title, l.slug,
  l.description, l.price::text as price, l.price_negotiable as "priceNegotiable",
  l.city_id as "cityId", l.locality_id as "localityId", l.project_name as "projectName",
  l.address, l.bedrooms, trim_scale(l.area_value)::text as "areaValue", l.area_unit as "areaUnit",
  trim_scale(l.area_normalized)::text as "areaNormalized", l.attributes, l.amenities,
  l.project_license_number as "projectLicenseNumber", ${at('submitted_at')} as "submittedAt",
  ${at('published_at')} as "publishedAt", ${at('expires_at')} as "expiresAt",
  ${at('created_at')} as "createdAt",
  case when l.status = 'rejected' then (
    select t.reason from state_transitions t
     where t.entity_type = 'listing' and t.entity_id = l.id and t.to_state = 'rejected'
     order by t.created_at desc limit 1) end as "rejectReason"`;

/** Who is acting: a professional (with their account) or a private owner (no account). */
export interface Seller {
  userId: string;
  accountId?: string;
  accountStatus?: string;
}

export interface ListingDeps {
  catalogUrl: string;
  /** `PLATFORM_AREA_BASE_UNIT`: an area in this unit needs no conversion. */
  areaBaseUnit: string;
}

/** The seller's own rows: by account for a professional, by user for an owner. */
function own(seller: Seller): [string, string[]] {
  return seller.accountId === undefined
    ? ['l.account_id is null and l.created_by = ?', [seller.userId]]
    : ['l.account_id = ?', [seller.accountId]];
}

function assertCanSell(seller: Seller): void {
  if (seller.accountId !== undefined && seller.accountStatus !== 'approved') {
    throw new ForbiddenError('Your professional profile must be approved before you list');
  }
}

interface Prepared {
  input: ListingInput;
  localityId: string | null;
  factor: number;
  dedupeHash: string | null;
}

/**
 * Checks everything that needs catalog or the text itself, before any transaction: the type's
 * kind and its attributes, the city and locality, the area unit, and contact details in free text.
 */
async function prepare(deps: ListingDeps, input: ListingInput): Promise<Prepared> {
  for (const field of ['title', 'description', 'projectName', 'address'] as const) {
    // eslint-disable-next-line security/detect-object-injection -- fixed field names above
    if (findContactDetails(input[field] ?? '') !== null) {
      throw new ValidationError(`body/${field} must not contain a phone number, email or link`);
    }
  }
  const kind = await resolvePropertyType(deps.catalogUrl, input.propertyTypeId);
  const schema = ATTRIBUTES.get(kind);
  const attributes = input.attributes ?? {};
  if (
    schema === undefined ? Object.keys(attributes).length > 0 : !Value.Check(schema, attributes)
  ) {
    throw new ValidationError(`body/attributes do not fit a ${kind}`);
  }
  const [area] = await resolveAreas(deps.catalogUrl, [input.localityId ?? input.cityId]);
  if (area?.cityId !== input.cityId) {
    throw new ValidationError('body/localityId must be a locality of the chosen city');
  }
  let factor = 1;
  if (input.areaUnit !== deps.areaBaseUnit) {
    const { data } = await internalGet<{ data: { unitCode: string; factor: number }[] }>(
      deps.catalogUrl,
      `/internal/unit-conversions?cityId=${input.cityId}`,
    );
    const match = data.find((c) => c.unitCode === input.areaUnit);
    if (match === undefined) throw new ValidationError('body/areaUnit is not a known unit');
    factor = match.factor;
  }
  const address = input.address
    ?.toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return {
    input,
    localityId: input.localityId ?? null,
    factor,
    dedupeHash:
      address === undefined || address === ''
        ? null
        : createHash('sha256')
            .update(`${address}|${input.localityId ?? input.cityId}`)
            .digest('hex'),
  };
}

function slugOf(title: string, id: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return `${base === '' ? 'listing' : base}-${id.slice(0, 8)}`;
}

/** The writable columns, in the order both the insert and the update use. */
function columns(p: Prepared): unknown[] {
  const i = p.input;
  return [
    i.purpose,
    i.propertyTypeId,
    i.title,
    i.description,
    i.price,
    i.priceNegotiable ?? false,
    i.cityId,
    p.localityId,
    i.projectName ?? null,
    i.address ?? null,
    i.bedrooms ?? null,
    i.areaValue,
    i.areaUnit,
    i.areaValue,
    p.factor,
    JSON.stringify(i.attributes ?? {}),
    // A Postgres array literal; codes are `[a-z0-9_]`, so no quoting is needed.
    `{${(i.amenities ?? []).join(',')}}`,
    i.projectLicenseNumber ?? null,
    p.dedupeHash,
  ];
}

async function recordTransition(
  em: Em,
  actor: Actor,
  id: string,
  from: string | null,
  to: string,
  reason: string | null = null,
): Promise<void> {
  await sql(
    em,
    `insert into state_transitions (id, entity_type, entity_id, from_state, to_state, actor_user_id, reason, created_at)
     values (?, 'listing', ?, ?, ?, ?, ?, now())`,
    [uuidv7(), id, from, to, actor.userId, reason],
  );
}

export async function getMyListing(em: Em, seller: Seller, id: string): Promise<MyListing> {
  const [where, params] = own(seller);
  const [row] = await sql<MyListing>(
    em,
    `select ${VIEW} from listings l where l.id = ? and ${where} and l.deleted_at is null`,
    [id, ...params],
  );
  if (row === undefined) throw new NotFoundError('Listing not found');
  return row;
}

export async function listMyListings(
  em: Em,
  seller: Seller,
  cursor: string | undefined,
): Promise<{ data: MyListing[]; nextCursor: string | null }> {
  const [where, params] = own(seller);
  const [after, lastId] = cursor === undefined ? [null, null] : decodeCursor(cursor);
  const rows = await sql<MyListing>(
    em,
    `select ${VIEW} from listings l
      where ${where} and l.deleted_at is null
        and (?::timestamptz is null or (l.created_at, l.id) < (?::timestamptz, ?::uuid))
      order by l.created_at desc, l.id desc limit ${String(PAGE + 1)}`,
    [...params, after, after, lastId],
  );
  const data = rows.slice(0, PAGE);
  const last = data.at(-1);
  return {
    data,
    nextCursor:
      rows.length > PAGE && last !== undefined ? encodeCursor(last.createdAt, last.id) : null,
  };
}

export async function createListing(
  em: Em,
  seller: Seller,
  actor: Actor,
  deps: ListingDeps,
  input: ListingInput,
): Promise<MyListing> {
  assertCanSell(seller);
  const prepared = await prepare(deps, input);
  const id = randomUUID();
  await em.transactional(async (tx) => {
    await sql(
      tx,
      `insert into listings (id, account_id, created_by, slug, purpose, property_type_id, title,
         description, price, price_negotiable, city_id, locality_id, project_name, address, bedrooms,
         area_value, area_unit, area_normalized, attributes, amenities, project_license_number,
         dedupe_hash, created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, round(?::numeric * ?::numeric, 2),
               ?::jsonb, ?::text[], ?, ?, now(), now())`,
      [id, seller.accountId ?? null, seller.userId, slugOf(input.title, id), ...columns(prepared)],
    );
    await recordTransition(tx, actor, id, null, 'draft');
  });
  return await getMyListing(em, seller, id);
}

/**
 * The whole listing again. A live or expired listing goes back to staff (`pending_review`) and
 * leaves public view; its public photo copies are deleted after the commit.
 */
export async function updateListing(
  em: Em,
  blob: BlobStore,
  seller: Seller,
  actor: Actor,
  deps: ListingDeps,
  id: string,
  input: ListingInput,
): Promise<MyListing> {
  assertCanSell(seller);
  const prepared = await prepare(deps, input);
  const [where, params] = own(seller);
  await em.transactional(async (tx) => {
    const [row] = await sql<{ from: string; to: string }>(
      tx,
      `update listings l set purpose = ?, property_type_id = ?, title = ?, description = ?, price = ?,
         price_negotiable = ?, city_id = ?, locality_id = ?, project_name = ?, address = ?,
         bedrooms = ?, area_value = ?, area_unit = ?, area_normalized = round(?::numeric * ?::numeric, 2),
         attributes = ?::jsonb, amenities = ?::text[], project_license_number = ?, dedupe_hash = ?,
         status = case when l.status in ('live', 'expired') then 'pending_review' else l.status end,
         submitted_at = case when l.status in ('live', 'expired') then now() else l.submitted_at end,
         updated_at = now()
        from listings old
       where l.id = old.id and l.id = ? and ${where} and l.deleted_at is null
         and l.status in ('draft', 'rejected', 'pending_review', 'live', 'expired')
       returning old.status as from, l.status as to`,
      [...columns(prepared), id, ...params],
    );
    if (row === undefined) await notEditable(tx, seller, id);
    else if (row.from !== row.to) await recordTransition(tx, actor, id, row.from, row.to);
  });
  await syncPublication(em, blob, id);
  return await getMyListing(em, seller, id);
}

/** 404 if it isn't the seller's, else 409 naming the status that blocks the change. */
async function notEditable(em: Em, seller: Seller, id: string): Promise<never> {
  const current = await getMyListing(em, seller, id);
  throw new ConflictError(`A ${current.status} listing cannot be changed now`);
}

class NoPlanError extends AppError {
  constructor() {
    super('NO_SUBSCRIPTION', 'An active plan is needed to list a property', 402);
  }
}

/** Draft or rejected, with at least one photo → staff review, then a duplicate check. */
export async function submitListing(
  em: Em,
  billingUrl: string,
  seller: Seller,
  actor: Actor,
  id: string,
): Promise<MyListing> {
  assertCanSell(seller);
  const [where, params] = own(seller);
  // Told now rather than at approval; approval asks again and takes the slot.
  if (seller.accountId !== undefined) {
    const { subscribed } = await entitlements(billingUrl, seller.accountId);
    if (!subscribed) throw new NoPlanError();
  }
  await em.transactional(async (tx) => {
    const [row] = await sql<{ from: string }>(
      tx,
      `update listings l set status = 'pending_review', submitted_at = now(), updated_at = now()
        from listings old
       where l.id = old.id and l.id = ? and ${where} and l.deleted_at is null
         and l.status in ('draft', 'rejected')
         and exists (select 1 from listing_media m where m.listing_id = l.id and m.kind = 'photo')
       returning old.status as from`,
      [id, ...params],
    );
    if (row === undefined) {
      const current = await getMyListing(tx, seller, id);
      if (current.status === 'draft' || current.status === 'rejected') {
        throw new ConflictError('Add at least one photo before sending it for review');
      }
      await notEditable(tx, seller, id);
    } else {
      await recordTransition(tx, actor, id, row.from, 'pending_review');
      await flagDuplicates(tx, id);
    }
  });
  return await getMyListing(em, seller, id);
}

/** Only a draft or a rejected listing can be deleted; anything staff saw stays on record. */
export async function deleteListing(em: Em, seller: Seller, id: string): Promise<void> {
  const [where, params] = own(seller);
  const [row] = await sql<{ id: string }>(
    em,
    `update listings l set deleted_at = now(), updated_at = now()
      where l.id = ? and ${where} and l.deleted_at is null and l.status in ('draft', 'rejected')
      returning l.id`,
    [id, ...params],
  );
  if (row === undefined) await notEditable(em, seller, id);
}
