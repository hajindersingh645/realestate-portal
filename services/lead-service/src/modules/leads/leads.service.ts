import { EXCHANGES, ROUTING_KEYS, type LeadUnlockedPayload } from '@hanu/contracts';
import {
  AppError,
  audit,
  ConflictError,
  countUpTo,
  decodeCursor,
  encodeCursor,
  ForbiddenError,
  internalGet,
  internalPost,
  NotFoundError,
  pgArray,
  outboxAdd,
  sql,
  UpstreamError,
  uuidv7,
  type Actor,
  type Em,
} from '@hanu/service-kit';
import { findContactDetails } from '@hanu/service-kit';

const PAGE = 50;
const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
const LIVE = `r.status = 'live' and r.expires_at > now() and r.deleted_at is null`;

/** What anyone may see: every detail of the need and the buyer's name, never a way to reach them. */
const PUBLIC = `r.id, c.name as "buyerName", r.purpose, r.property_type_id as "propertyTypeId",
  coalesce((select json_agg(json_build_object('locationId', l.location_id, 'cityId', l.city_id)
                            order by l.location_id)
              from requirement_locations l where l.requirement_id = r.id), '[]') as areas,
  r.budget_min::text as "budgetMin", r.budget_max::text as "budgetMax", r.bedrooms,
  trim_scale(r.area_min)::text as "areaMin", trim_scale(r.area_max)::text as "areaMax",
  r.area_unit as "areaUnit", r.possession, r.timeline, r.loan_needed as "loanNeeded",
  r.preferences, r.notes,
  to_char(r.published_at at time zone 'UTC', ${ISO}) as "publishedAt",
  to_char(r.expires_at at time zone 'UTC', ${ISO}) as "expiresAt",
  r.unlock_count as "unlockCount", r.max_unlocks as "maxUnlocks"`;

export interface PublicRequirement {
  id: string;
  buyerName: string;
  purpose: string;
  propertyTypeId: string;
  areas: { locationId: string; cityId: string }[];
  budgetMin: string;
  budgetMax: string;
  bedrooms: number[];
  areaMin: string | null;
  areaMax: string | null;
  areaUnit: string | null;
  possession: string | null;
  timeline: string | null;
  loanNeeded: boolean | null;
  preferences: Record<string, boolean | string>;
  notes: string | null;
  publishedAt: string;
  expiresAt: string;
  unlockCount: number;
  maxUnlocks: number;
}

/** A name that itself carries a number or link is shown as "Buyer". */
function masked<T extends { buyerName: string | null }>(row: T): T & { buyerName: string } {
  const name = row.buyerName ?? '';
  return { ...row, buyerName: name === '' || findContactDetails(name) !== null ? 'Buyer' : name };
}

export interface PublicFilter {
  cityId?: string;
  locationId?: string;
  propertyTypeId?: string;
  /** Comma-separated: any of these types (a location page's property kind). */
  propertyTypeIds?: string;
  purpose?: string;
  cursor?: string;
}

/** Conditions on `requirements r`, shared by the list and the count so the two always agree. */
function where(filter: PublicFilter): [string, unknown[]] {
  const v = (x: string | undefined): string | null => x ?? null;
  return [
    `${LIVE}
        and (?::uuid is null or exists (select 1 from requirement_locations l
                                         where l.requirement_id = r.id and l.city_id = ?::uuid))
        and (?::uuid is null or exists (select 1 from requirement_locations l
                                         where l.requirement_id = r.id and l.location_id = ?::uuid))
        and (?::uuid is null or r.property_type_id = ?::uuid)
        and (?::text is null or r.purpose = ?)
        and (?::uuid[] is null or r.property_type_id = any(?::uuid[]))`,
    [
      ...[filter.cityId, filter.locationId, filter.propertyTypeId, filter.purpose]
        .map(v)
        .flatMap((x) => [x, x]),
      pgArray(filter.propertyTypeIds),
      pgArray(filter.propertyTypeIds),
    ],
  ];
}

export async function countPublicRequirements(
  em: Em,
  filter: PublicFilter,
): Promise<{ count: number; more: boolean }> {
  const [conditions, params] = where(filter);
  return await countUpTo(em, `from requirements r where ${conditions}`, params);
}

/** Live requirements for the public site, newest first, 50 a page. */
export async function listPublicRequirements(
  em: Em,
  filter: PublicFilter,
): Promise<{ data: PublicRequirement[]; nextCursor: string | null }> {
  const [at, lastId] = filter.cursor === undefined ? [null, null] : decodeCursor(filter.cursor);
  const [conditions, params] = where(filter);
  const rows = await sql<PublicRequirement & { cursorAt: string }>(
    em,
    `select ${PUBLIC}, to_char(r.published_at at time zone 'UTC', ${ISO}) as "cursorAt"
       from requirements r left join buyer_contacts c on c.buyer_id = r.buyer_id
      where ${conditions}
        and (?::timestamptz is null or (r.published_at, r.id) < (?::timestamptz, ?::uuid))
      order by r.published_at desc, r.id desc
      limit ${String(PAGE + 1)}`,
    [...params, at, at, lastId],
  );
  const data = rows.slice(0, PAGE).map(masked);
  const last = data.at(-1);
  return {
    data, // `cursorAt` is dropped by the route's response schema
    nextCursor:
      rows.length > PAGE && last !== undefined ? encodeCursor(last.cursorAt, last.id) : null,
  };
}

export async function getPublicRequirement(em: Em, id: string): Promise<PublicRequirement> {
  const [row] = await sql<PublicRequirement>(
    em,
    `select ${PUBLIC} from requirements r left join buyer_contacts c on c.buyer_id = r.buyer_id
      where r.id = ? and ${LIVE}`,
    [id],
  );
  if (row === undefined) throw new NotFoundError('Requirement not found');
  return masked(row);
}

export interface MyLead extends PublicRequirement {
  unlockId: string;
  unlockedAt: string;
  buyer: { name: string; phone: string };
}

export interface LeadCaller {
  userId: string;
  accountId?: string;
  accountStatus?: string;
}

/** Its own code, so the dashboard can say "full" or "buy a plan". */
class LeadError extends AppError {
  constructor(code: string, message: string, status = 409) {
    super(code, message, status);
  }
}

export interface LeadUrls {
  billingUrl: string;
  identityUrl: string;
}

interface Pending {
  id: string;
  requirementId: string;
  accountId: string;
  userId: string;
}

interface ChargeAnswer {
  status: 'applied' | 'declined' | 'refunded';
  source?: 'quota' | 'points';
  reason?: 'no_subscription' | 'insufficient_points';
}

const DECLINED = new Map([
  ['no_subscription', ['NO_SUBSCRIPTION', 'An active plan is needed to unlock leads']],
  ['insufficient_points', ['INSUFFICIENT_POINTS', 'Not enough unlocks or points left']],
]);

const cancelled = () => new LeadError('UNLOCK_CANCELLED', 'This unlock was cancelled; try again');

/** Takes the reservation back: the unlock is kept as `failed` and the slot is free again. */
async function release(tx: Em, unlock: Pending): Promise<void> {
  const [row] = await sql(
    tx,
    `update lead_unlocks set status = 'failed' where id = ? and status = 'pending' returning id`,
    [unlock.id],
  );
  if (row === undefined) return;
  await sql(tx, 'update requirements set unlock_count = unlock_count - 1 where id = ?', [
    unlock.requirementId,
  ]);
}

/**
 * Refunds, then releases. The row stays locked meanwhile, so a late confirmation waits and then
 * finds it failed. Billing remembers the refund even if it never saw the charge.
 */
async function cancel(em: Em, billingUrl: string, unlock: Pending): Promise<void> {
  await em.transactional(async (tx) => {
    const [pending] = await sql(
      tx,
      `select 1 from lead_unlocks where id = ? and status = 'pending' for update`,
      [unlock.id],
    );
    if (pending === undefined) return;
    await internalPost(billingUrl, `/internal/charges/${unlock.id}/refund`, {});
    await release(tx, unlock);
  });
}

/** The professional's name for the buyer's message; a message is sent either way. */
async function accountName(identityUrl: string, accountId: string): Promise<string> {
  try {
    const { data } = await internalGet<{ data: { id: string; displayName: string }[] }>(
      identityUrl,
      `/internal/accounts?ids=${accountId}`,
    );
    return data[0]?.displayName ?? 'A verified property expert';
  } catch {
    return 'A verified property expert';
  }
}

async function confirm(
  em: Em,
  urls: LeadUrls,
  actor: Actor,
  unlock: Pending,
  source: string,
): Promise<void> {
  const professionalName = await accountName(urls.identityUrl, unlock.accountId);
  const lost = await em.transactional(async (tx) => {
    const [row] = await sql<{ buyerId: string }>(
      tx,
      `update lead_unlocks u set status = 'active', charge_source = ?, unlocked_at = now()
         from requirements r
        where u.id = ? and u.status = 'pending' and r.id = u.requirement_id
        returning r.buyer_id as "buyerId"`,
      [source, unlock.id],
    );
    if (row === undefined) {
      const [current] = await sql<{ status: string }>(
        tx,
        'select status from lead_unlocks where id = ?',
        [unlock.id],
      );
      return current?.status !== 'active';
    }
    const event: LeadUnlockedPayload = {
      requirementId: unlock.requirementId,
      buyerUserId: row.buyerId,
      accountId: unlock.accountId,
      professionalName,
    };
    await outboxAdd(tx, {
      exchange: EXCHANGES.lead,
      routingKey: ROUTING_KEYS.leadUnlocked,
      producer: actor.service,
      payload: event,
    });
    await audit(tx, EXCHANGES.lead, actor, {
      action: 'lead.unlocked',
      targetType: 'requirement',
      targetId: unlock.requirementId,
    });
    return false;
  });
  if (lost) {
    // Released by a parallel request before this charge landed: give the charge back.
    await internalPost(urls.billingUrl, `/internal/charges/${unlock.id}/refund`, {});
    throw cancelled();
  }
}

/**
 * Charges a pending unlock and finishes it. The unlock's id is the charge key, so doing this
 * again never charges twice. `processing` means billing did not answer: the sweep finishes it.
 */
async function settle(
  em: Em,
  urls: LeadUrls,
  actor: Actor,
  unlock: Pending,
): Promise<'active' | 'processing'> {
  let answer: ChargeAnswer;
  try {
    const [live] = await sql(em, `select 1 from requirements r where r.id = ? and ${LIVE}`, [
      unlock.requirementId,
    ]);
    if (live === undefined) {
      await cancel(em, urls.billingUrl, unlock);
      throw new NotFoundError('Requirement not found');
    }
    answer = await internalPost<ChargeAnswer>(urls.billingUrl, '/internal/charges', {
      idempotencyKey: unlock.id,
      accountId: unlock.accountId,
      action: 'lead.unlock',
      referenceId: unlock.requirementId,
    });
  } catch (error) {
    if (error instanceof UpstreamError) return 'processing';
    throw error;
  }
  if (answer.status === 'applied') {
    await confirm(em, urls, actor, unlock, answer.source ?? 'quota');
    return 'active';
  }
  await em.transactional(async (tx) => {
    await release(tx, unlock);
  });
  const declined = DECLINED.get(answer.reason ?? '');
  if (answer.status === 'refunded' || declined === undefined) throw cancelled();
  throw new LeadError(declined[0] ?? '', declined[1] ?? '', 402);
}

/** Takes a slot as `pending`. The cap is the `where` of one update, so a 6th never gets in. */
async function reserve(
  em: Em,
  accountId: string,
  userId: string,
  id: string,
): Promise<Pending & { status: string }> {
  return await em.transactional(async (tx) => {
    // Unlocks of one lead queue on its row, so a double click can't pass the check below twice.
    await sql(tx, 'select 1 from requirements where id = ? for update', [id]);
    const [existing] = await sql<{ id: string; status: string; userId: string }>(
      tx,
      `select id, status, user_id as "userId" from lead_unlocks
        where requirement_id = ? and account_id = ? and status <> 'failed'`,
      [id, accountId],
    );
    if (existing !== undefined) return { ...existing, requirementId: id, accountId };
    const [taken] = await sql<{ id: string }>(
      tx,
      `update requirements r set unlock_count = unlock_count + 1, updated_at = now()
        where r.id = ? and ${LIVE} and unlock_count < max_unlocks
       returning id`,
      [id],
    );
    if (taken === undefined) {
      const [live] = await sql(tx, `select 1 from requirements r where r.id = ? and ${LIVE}`, [id]);
      if (live === undefined) throw new NotFoundError('Requirement not found');
      throw new LeadError('LEAD_FULL', 'This lead is full');
    }
    const unlockId = uuidv7();
    await sql(
      tx,
      `insert into lead_unlocks (id, requirement_id, account_id, user_id, status, unlocked_at)
       values (?, ?, ?, ?, 'pending', now())`,
      [unlockId, id, accountId, userId],
    );
    return { id: unlockId, status: 'pending', requirementId: id, accountId, userId };
  });
}

/**
 * "I'm interested": an approved professional account pays for the buyer's contact
 * (architecture §12.3). A second click returns the same unlock.
 */
export async function unlockRequirement(
  em: Em,
  urls: LeadUrls,
  caller: LeadCaller,
  actor: Actor,
  id: string,
): Promise<MyLead | 'processing'> {
  const accountId = caller.accountId;
  if (accountId === undefined || caller.accountStatus !== 'approved') {
    throw new ForbiddenError('Only an approved professional account can unlock a lead');
  }
  const unlock = await reserve(em, accountId, caller.userId, id);
  if (unlock.status === 'refunded') {
    throw new LeadError('LEAD_REFUNDED', 'This lead was refunded to your account');
  }
  if (unlock.status === 'pending' && (await settle(em, urls, actor, unlock)) === 'processing') {
    return 'processing';
  }
  const [lead] = (await myLeads(em, accountId, null, id)).data;
  if (lead === undefined) throw new ConflictError('Unlock could not be read back');
  return lead;
}

/**
 * Every minute: finishes unlocks whose request never did. After 15 minutes without an answer
 * from billing the charge is refunded and the slot released. Safe on every instance.
 */
export async function sweepPendingUnlocks(
  em: Em,
  urls: LeadUrls,
  service: string,
  onError: (error: unknown) => void = () => undefined,
): Promise<void> {
  const rows = await sql<Pending & { old: boolean }>(
    em,
    `select id, requirement_id as "requirementId", account_id as "accountId",
            user_id as "userId", unlocked_at < now() - interval '15 minutes' as old
       from lead_unlocks where status = 'pending' and unlocked_at < now() - interval '1 minute'
      order by unlocked_at limit 100`,
  );
  for (const unlock of rows) {
    try {
      const actor = { service, userId: unlock.userId, ip: null };
      const outcome = await settle(em, urls, actor, unlock);
      if (outcome === 'processing' && unlock.old) await cancel(em, urls.billingUrl, unlock);
    } catch (error) {
      // A decline or a closed requirement has already released the unlock.
      if (!(error instanceof LeadError || error instanceof NotFoundError)) onError(error);
    }
  }
}

async function myLeads(
  em: Em,
  accountId: string,
  cursor: string | null,
  onlyId: string | null = null,
): Promise<{ data: MyLead[]; nextCursor: string | null }> {
  const [at, lastId] = cursor === null ? [null, null] : decodeCursor(cursor);
  const rows = await sql<MyLead & { cursorAt: string }>(
    em,
    `select ${PUBLIC}, u.id as "unlockId",
            to_char(u.unlocked_at at time zone 'UTC', ${ISO}) as "unlockedAt",
            to_char(u.unlocked_at at time zone 'UTC', ${ISO}) as "cursorAt",
            json_build_object('name', c.name, 'phone', c.phone) as buyer
       from lead_unlocks u
       join requirements r on r.id = u.requirement_id
       left join buyer_contacts c on c.buyer_id = r.buyer_id
      where u.account_id = ? and u.status = 'active'
        and (?::uuid is null or r.id = ?::uuid)
        and (?::timestamptz is null or (u.unlocked_at, u.id) < (?::timestamptz, ?::uuid))
      order by u.unlocked_at desc, u.id desc
      limit ${String(PAGE + 1)}`,
    [accountId, onlyId, onlyId, at, at, lastId],
  );
  const data = rows.slice(0, PAGE);
  const last = data.at(-1);
  return {
    data,
    nextCursor:
      rows.length > PAGE && last !== undefined ? encodeCursor(last.cursorAt, last.unlockId) : null,
  };
}

/** My Leads: what this account unlocked, with the buyer's name and phone. */
export async function listMyLeads(
  em: Em,
  caller: LeadCaller,
  cursor: string | undefined,
): Promise<{ data: MyLead[]; nextCursor: string | null }> {
  if (caller.accountId === undefined) return { data: [], nextCursor: null };
  return await myLeads(em, caller.accountId, cursor ?? null);
}

export interface UnlockedBy {
  accountId: string;
  unlockedAt: string;
  slug: string | null;
  displayName: string | null;
  type: string | null;
  licenseNumber: string | null;
}

/** The buyer's "Unlocked by": who took their contact. Names come from identity when it answers. */
export async function listUnlocksForBuyer(
  em: Em,
  buyerId: string,
  id: string,
  identityUrl: string,
): Promise<{ data: UnlockedBy[]; namesUnavailable: boolean }> {
  const [own] = await sql(
    em,
    'select 1 from requirements where id = ? and buyer_id = ? and deleted_at is null',
    [id, buyerId],
  );
  if (own === undefined) throw new NotFoundError('Requirement not found');
  const rows = await sql<{ accountId: string; unlockedAt: string }>(
    em,
    `select account_id as "accountId", to_char(unlocked_at at time zone 'UTC', ${ISO}) as "unlockedAt"
       from lead_unlocks where requirement_id = ? and status = 'active' order by unlocked_at`,
    [id],
  );
  if (rows.length === 0) return { data: [], namesUnavailable: false };
  const blank = { slug: null, displayName: null, type: null, licenseNumber: null };
  try {
    const { data } = await internalGet<{
      data: {
        id: string;
        slug: string;
        displayName: string;
        type: string;
        licenseNumber: string | null;
      }[];
    }>(identityUrl, `/internal/accounts?ids=${rows.map((r) => r.accountId).join(',')}`);
    const found = new Map(data.map((a) => [a.id, a]));
    return {
      data: rows.map((r) => {
        const a = found.get(r.accountId);
        return a === undefined
          ? { ...r, ...blank }
          : {
              ...r,
              slug: a.slug,
              displayName: a.displayName,
              type: a.type,
              licenseNumber: a.licenseNumber,
            };
      }),
      namesUnavailable: false,
    };
  } catch {
    return { data: rows.map((r) => ({ ...r, ...blank })), namesUnavailable: true };
  }
}
