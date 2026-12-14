import { releaseCharge } from '../billing/index.js';
import {
  EXCHANGES,
  LISTING_STATUSES,
  ROUTING_KEYS,
  type ListingDecision,
  type ListingDecisionPayload,
  type ListingStatus,
} from '@hanu/contracts';
import {
  audit,
  ConflictError,
  decodeCursor,
  encodeCursor,
  NotFoundError,
  outboxAdd,
  sql,
  ValidationError,
  type Actor,
  type BlobStore,
  type Em,
} from '@hanu/service-kit';
import type { Readable } from 'node:stream';
import { getMyListing, type MyListing, type Seller } from '../listings/index.js';
import { listMedia, type MediaView } from '../media/index.js';
import { activate, endActivation, recordTransition, syncPublication } from './publish.js';

const PAGE = 50;
const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;

/** Which statuses each decision moves from, and to. Anything else is a 409 from the `where`. */
const MOVES = new Map<ListingDecision, { from: ListingStatus[]; to: ListingStatus }>([
  ['approve', { from: ['pending_review'], to: 'live' }],
  ['reject', { from: ['pending_review'], to: 'rejected' }],
  ['hide', { from: ['live'], to: 'hidden' }],
  ['remove', { from: ['pending_review', 'live', 'paused', 'hidden', 'expired'], to: 'removed' }],
]);

export interface StaffListingRow {
  id: string;
  status: ListingStatus;
  title: string;
  purpose: string;
  propertyTypeId: string;
  cityId: string;
  sellerKind: 'account' | 'owner';
  accountId: string | null;
  createdBy: string;
  openFlags: number;
  submittedAt: string | null;
  createdAt: string;
}

const ROW = `l.id, l.status, l.title, l.purpose, l.property_type_id as "propertyTypeId",
  l.city_id as "cityId", case when l.account_id is null then 'owner' else 'account' end as "sellerKind",
  l.account_id as "accountId", l.created_by as "createdBy",
  (select count(*)::int from listing_flags f where f.listing_id = l.id and f.status = 'open') as "openFlags",
  to_char(l.submitted_at at time zone 'UTC', ${ISO}) as "submittedAt",
  to_char(l.created_at at time zone 'UTC', ${ISO}) as "createdAt"`;

export async function listListingsForStaff(
  em: Em,
  filter: { status?: ListingStatus; q?: string; cursor?: string },
): Promise<{ data: StaffListingRow[]; nextCursor: string | null }> {
  const [after, lastId] = filter.cursor === undefined ? [null, null] : decodeCursor(filter.cursor);
  const q = filter.q === undefined || filter.q === '' ? null : `%${filter.q}%`;
  const rows = await sql<StaffListingRow>(
    em,
    `select ${ROW} from listings l
      where l.deleted_at is null and l.status <> 'draft'
        and (?::text is null or l.status = ?) and (?::text is null or l.title ilike ?)
        and (?::timestamptz is null or (l.created_at, l.id) < (?::timestamptz, ?::uuid))
      order by l.created_at desc, l.id desc limit ${String(PAGE + 1)}`,
    [filter.status ?? null, filter.status ?? null, q, q, after, after, lastId],
  );
  const data = rows.slice(0, PAGE);
  const last = data.at(-1);
  return {
    data,
    nextCursor:
      rows.length > PAGE && last !== undefined ? encodeCursor(last.createdAt, last.id) : null,
  };
}

export type ListingCounts = Record<Exclude<ListingStatus, 'draft'> | 'all', number>;

export async function countListingsForStaff(em: Em, q: string | undefined): Promise<ListingCounts> {
  const like = q === undefined || q === '' ? null : `%${q}%`;
  const rows = await sql<{ status: ListingStatus; n: number }>(
    em,
    `select status, count(*)::int as n from listings
      where deleted_at is null and status <> 'draft' and (?::text is null or title ilike ?)
      group by status`,
    [like, like],
  );
  const counts = Object.fromEntries(
    LISTING_STATUSES.filter((s) => s !== 'draft').map((s) => [s, 0]),
  ) as ListingCounts;
  const byStatus = new Map(rows.map((r) => [r.status, r.n]));
  for (const key of Object.keys(counts) as (keyof ListingCounts)[]) {
    if (key !== 'all') counts[key] = byStatus.get(key) ?? 0; // eslint-disable-line security/detect-object-injection -- keys of counts
  }
  counts.all = rows.reduce((sum, r) => sum + r.n, 0);
  return counts;
}

export interface StaffListingView extends MyListing {
  sellerKind: 'account' | 'owner';
  accountId: string | null;
  createdBy: string;
  media: MediaView[];
  transitions: {
    fromStatus: string | null;
    toStatus: string;
    reason: string | null;
    actorUserId: string | null;
    createdAt: string;
  }[];
  flags: {
    id: string;
    kind: string;
    matchedListingId: string | null;
    status: string;
    createdAt: string;
  }[];
}

export async function getListingForStaff(em: Em, id: string): Promise<StaffListingView> {
  const [owner] = await sql<{ accountId: string | null; createdBy: string }>(
    em,
    'select account_id as "accountId", created_by as "createdBy" from listings where id = ? and deleted_at is null',
    [id],
  );
  if (owner === undefined) throw new NotFoundError('Listing not found');
  const seller: Seller =
    owner.accountId === null
      ? { userId: owner.createdBy }
      : { userId: owner.createdBy, accountId: owner.accountId };
  const listing = await getMyListing(em, seller, id);
  const transitions = await sql<StaffListingView['transitions'][number]>(
    em,
    `select from_state as "fromStatus", to_state as "toStatus", reason, actor_user_id as "actorUserId",
            to_char(created_at at time zone 'UTC', ${ISO}) as "createdAt"
       from state_transitions where entity_type = 'listing' and entity_id = ? order by created_at, id`,
    [id],
  );
  const flags = await sql<StaffListingView['flags'][number]>(
    em,
    `select id, kind, matched_listing_id as "matchedListingId", status,
            to_char(created_at at time zone 'UTC', ${ISO}) as "createdAt"
       from listing_flags where listing_id = ? order by created_at`,
    [id],
  );
  return {
    ...listing,
    sellerKind: owner.accountId === null ? 'owner' : 'account',
    accountId: owner.accountId,
    createdBy: owner.createdBy,
    media: await listMedia(em, id),
    transitions,
    flags,
  };
}

/**
 * Staff decide. The move is one `update … where status in (from)`, so two staff deciding at once
 * cannot both win. Public copies follow the new status after the commit.
 */
export async function decideListing(
  em: Em,
  blob: BlobStore,
  billingUrl: string,
  actor: Actor,
  id: string,
  action: ListingDecision,
  reason: string | undefined,
): Promise<StaffListingView> {
  const move = MOVES.get(action);
  if (move === undefined) throw new ValidationError('body/action Unknown action');
  const why = action === 'approve' ? null : (reason?.trim() ?? '');
  if (why !== null && why.length < 3) throw new ValidationError('body/reason Give a reason');
  let unusedKey: string | undefined;
  await em.transactional(async (tx) => {
    const [row] =
      move.to === 'live'
        ? await activatedRow(tx, billingUrl, id, move.from, (key) => (unusedKey = key))
        : await sql<{ from: string; createdBy: string }>(
            tx,
            `update listings l set status = ?, updated_at = now() from listings old
              where l.id = old.id and l.id = ? and l.deleted_at is null and l.status = any(?::text[])
              returning old.status as from, l.created_by as "createdBy"`,
            [move.to, id, `{${move.from.join(',')}}`],
          );
    if (row === undefined) {
      const [current] = await sql<{ status: string }>(
        tx,
        'select status from listings where id = ? and deleted_at is null',
        [id],
      );
      if (current === undefined) throw new NotFoundError('Listing not found');
      throw new ConflictError(`A ${current.status} listing cannot be ${action}d`);
    }
    if (move.to !== 'live') await endActivation(tx, id, action === 'hide' ? 'hidden' : 'removed');
    await recordTransition(tx, actor.userId, id, row.from, move.to, why);
    await audit(tx, EXCHANGES.listing, actor, {
      action: `listing.${action}`,
      targetType: 'listing',
      targetId: id,
      diff: { before: { status: row.from }, after: { status: move.to, reason: why } },
    });
    if (action === 'approve' || action === 'reject') {
      const payload: ListingDecisionPayload = {
        listingId: id,
        sellerUserId: row.createdBy,
        status: action === 'approve' ? 'live' : 'rejected',
        reason: why,
      };
      await outboxAdd(tx, {
        exchange: EXCHANGES.listing,
        routingKey:
          action === 'approve' ? ROUTING_KEYS.listingApproved : ROUTING_KEYS.listingRejected,
        producer: actor.service,
        payload,
      });
    }
  });
  if (unusedKey !== undefined) await releaseCharge(billingUrl, unusedKey);
  await syncPublication(em, blob, id);
  return await getListingForStaff(em, id);
}

async function activatedRow(
  tx: Em,
  billingUrl: string,
  id: string,
  from: string[],
  keep: (unusedKey: string | undefined) => void,
): Promise<{ from: string; createdBy: string }[]> {
  const done = await activate(tx, billingUrl, id, from);
  if (done === undefined) return [];
  keep(done.unusedKey);
  return await sql<{ from: string; createdBy: string }>(
    tx,
    'select ? as from, created_by as "createdBy" from listings where id = ?',
    [done.from, id],
  );
}

/** An expired listing goes live again for a new period; its content was already approved. */
export async function refreshListing(
  em: Em,
  blob: BlobStore,
  billingUrl: string,
  seller: Seller,
  actor: Actor,
  id: string,
): Promise<MyListing> {
  const owned =
    seller.accountId === undefined
      ? ['account_id is null and created_by = ?', seller.userId]
      : ['account_id = ?', seller.accountId];
  let unusedKey: string | undefined;
  await em.transactional(async (tx) => {
    const [row] = await sql<{ status: string }>(
      tx,
      `select status from listings where id = ? and ${String(owned[0])} and deleted_at is null for update`,
      [id, owned[1]],
    );
    if (row === undefined) throw new NotFoundError('Listing not found');
    if (row.status !== 'expired')
      throw new ConflictError('Only an expired listing can be refreshed');
    unusedKey = (await activate(tx, billingUrl, id, ['expired']))?.unusedKey;
    await recordTransition(tx, actor.userId, id, 'expired', 'live', null);
  });
  if (unusedKey !== undefined) await releaseCharge(billingUrl, unusedKey);
  await syncPublication(em, blob, id);
  return await getMyListing(em, seller, id);
}

/** Hourly: live listings past `expires_at` become expired and their live period ends. */
export async function expireListings(em: Em): Promise<number> {
  return await em.transactional(async (tx) => {
    const gone = await sql<{ id: string }>(
      tx,
      `update listings set status = 'expired', updated_at = now()
        where status = 'live' and expires_at <= now() returning id`,
    );
    for (const { id } of gone) {
      await endActivation(tx, id, 'expired');
      await recordTransition(tx, null, id, 'live', 'expired', null);
    }
    return gone.length;
  });
}

/**
 * Staff suspended or banned the seller's account: their live listings pause. Reinstated: paused
 * listings still within their period go live again, the rest expire. Safe to run twice.
 */
export async function applyAccountStatus(
  em: Em,
  blob: BlobStore,
  accountId: string,
  status: string,
): Promise<void> {
  const changed =
    status === 'approved'
      ? await sql<{ id: string; to: string }>(
          em,
          `update listings set status = case when expires_at > now() then 'live' else 'expired' end,
                  updated_at = now()
            where account_id = ? and status = 'paused' returning id, status as to`,
          [accountId],
        )
      : status === 'suspended' || status === 'banned'
        ? await sql<{ id: string; to: string }>(
            em,
            `update listings set status = 'paused', updated_at = now()
              where account_id = ? and status = 'live' returning id, status as to`,
            [accountId],
          )
        : [];
  for (const row of changed) {
    const from = row.to === 'paused' ? 'live' : 'paused';
    await recordTransition(em, null, row.id, from, row.to, `account ${status}`);
    await syncPublication(em, blob, row.id);
  }
}

/** The private file, for staff checking a listing. */
export async function readMediaForStaff(
  em: Em,
  blob: BlobStore,
  listingId: string,
  mediaId: string,
): Promise<{ contentType: string; body: Readable }> {
  const [row] = await sql<{ blobName: string; contentType: string }>(
    em,
    `select blob_name as "blobName", content_type as "contentType" from listing_media
      where id = ? and listing_id = ?`,
    [mediaId, listingId],
  );
  if (row === undefined) throw new NotFoundError('Photo not found');
  return { contentType: row.contentType, body: await blob.read(row.blobName) };
}

export async function listFlags(
  em: Em,
  status: 'open' | 'resolved',
): Promise<
  {
    id: string;
    listingId: string;
    kind: string;
    matchedListingId: string | null;
    createdAt: string;
  }[]
> {
  return await sql(
    em,
    `select id, listing_id as "listingId", kind, matched_listing_id as "matchedListingId",
            to_char(created_at at time zone 'UTC', ${ISO}) as "createdAt"
       from listing_flags where status = ? order by created_at desc limit 200`,
    [status],
  );
}

export async function resolveFlag(em: Em, actor: Actor, id: string): Promise<void> {
  const [row] = await sql(
    em,
    `update listing_flags set status = 'resolved', resolved_by = ?, resolved_at = now()
      where id = ? and status = 'open' returning id`,
    [actor.userId, id],
  );
  if (row === undefined) throw new NotFoundError('Open flag not found');
}
