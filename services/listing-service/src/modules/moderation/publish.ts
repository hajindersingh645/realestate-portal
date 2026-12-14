import { AppError, getSetting, sql, uuidv7, type BlobStore, type Em } from '@hanu/service-kit';
import { chargeListing, entitlements } from '../billing/index.js';

/**
 * Makes the public copies match the status: a live listing's media are published, anything
 * else's are deleted. Safe to repeat; called after each status change and by the hourly job.
 */
export async function syncPublication(em: Em, blob: BlobStore, listingId: string): Promise<void> {
  const media = await sql<{
    id: string;
    blobName: string;
    publicName: string | null;
    live: boolean;
  }>(
    em,
    `select m.id, m.blob_name as "blobName", m.public_blob_name as "publicName",
            (l.status = 'live') as live
       from listing_media m join listings l on l.id = m.listing_id
      where m.listing_id = ?`,
    [listingId],
  );
  for (const m of media) {
    if (m.live && m.publicName === null) {
      const publicName = await blob.publish(m.blobName);
      await sql(em, 'update listing_media set public_blob_name = ? where id = ?', [
        publicName,
        m.id,
      ]);
    } else if (!m.live && m.publicName !== null) {
      await blob.unpublish(m.publicName);
      await sql(em, 'update listing_media set public_blob_name = null where id = ?', [m.id]);
    }
  }
}

/** Listings whose public copies disagree with their status (a failed sync), at most 100. */
export async function reconcilePublication(em: Em, blob: BlobStore): Promise<number> {
  const rows = await sql<{ id: string }>(
    em,
    `select distinct l.id from listings l join listing_media m on m.listing_id = l.id
      where (l.status = 'live') <> (m.public_blob_name is not null)
      limit 100`,
  );
  for (const row of rows) await syncPublication(em, blob, row.id);
  return rows.length;
}

/** 402 or 409 with its own code, so the panel can say why a listing cannot go live. */
export class SlotError extends AppError {
  constructor(code: string, message: string, status = 402) {
    super(code, message, status);
  }
}

interface Slot {
  type: 'plan' | 'points' | 'owner';
  /** Plan slots only: the charge key that was not needed. */
  unusedKey?: string;
}

/** A private owner has no plan: a number of live listings, free (plan D11). */
async function ownerSlot(tx: Em, userId: string): Promise<Slot> {
  await sql(tx, 'select pg_advisory_xact_lock(hashtext(?::text))', [userId]);
  const limit = await getSetting<number>(tx, 'listing.owner.activeLimit');
  const [used] = await sql<{ n: number }>(
    tx,
    `select count(*)::int as n from listings
      where account_id is null and created_by = ? and status = 'live' and deleted_at is null`,
    [userId],
  );
  if ((used?.n ?? 0) >= limit) {
    throw new SlotError('OWNER_LIMIT', `An owner can have ${String(limit)} live listing(s)`, 409);
  }
  return { type: 'owner' };
}

/** A free slot of the plan, else points. The key is the listing's next live period. */
async function accountSlot(
  tx: Em,
  billingUrl: string,
  accountId: string,
  listingId: string,
  key: string,
): Promise<Slot> {
  // One activation of an account at a time, so two cannot both take the last slot.
  await sql(tx, 'select pg_advisory_xact_lock(hashtext(?::text))', [accountId]);
  const plan = await entitlements(billingUrl, accountId);
  if (!plan.subscribed) {
    throw new SlotError('NO_SUBSCRIPTION', 'The seller has no active plan');
  }
  const [used] = await sql<{ n: number }>(
    tx,
    `select count(*)::int as n from listing_activations a join listings l on l.id = a.listing_id
      where l.account_id = ? and a.slot_type = 'plan' and a.ends_at is null`,
    [accountId],
  );
  if ((used?.n ?? 0) < plan.activeListings) return { type: 'plan', unusedKey: key };
  const charged = await chargeListing(billingUrl, { key, accountId, listingId });
  if (charged.status !== 'applied') {
    throw new SlotError('INSUFFICIENT_POINTS', 'The seller has no free slot and too few points');
  }
  return { type: 'points' };
}

/**
 * A new live period: takes a slot, sets `expires_at` from `listing.validityDays` and adds an
 * activation row. Nothing is taken if the listing is not in `from`. A charge whose transaction
 * then fails is answered again, not repeated, by the next attempt with the same key.
 */
export async function activate(
  tx: Em,
  billingUrl: string,
  listingId: string,
  from: string[],
): Promise<{ from: string; unusedKey?: string } | undefined> {
  const [listing] = await sql<{
    accountId: string | null;
    createdBy: string;
    status: string;
    current: boolean;
  }>(
    tx,
    `select account_id as "accountId", created_by as "createdBy", status,
            coalesce(expires_at > now(), false) as current
       from listings where id = ? and deleted_at is null for update`,
    [listingId],
  );
  if (listing === undefined || !from.includes(listing.status)) return undefined;
  const [open] = await sql(
    tx,
    'select 1 from listing_activations where listing_id = ? and ends_at is null',
    [listingId],
  );
  if (open !== undefined) {
    // An edited live listing still holds its slot: same period, nothing more taken.
    if (listing.current) {
      await sql(
        tx,
        `update listings set status = 'live', published_at = now(), updated_at = now()
          where id = ?`,
        [listingId],
      );
      return { from: listing.status };
    }
    await endActivation(tx, listingId, 'expired');
  }
  const [last] = await sql<{ seq: number }>(
    tx,
    'select coalesce(max(seq), 0)::int as seq from listing_activations where listing_id = ?',
    [listingId],
  );
  const seq = (last?.seq ?? 0) + 1;
  const slot =
    listing.accountId === null
      ? await ownerSlot(tx, listing.createdBy)
      : await accountSlot(
          tx,
          billingUrl,
          listing.accountId,
          listingId,
          `listing:${listingId}:${String(seq)}`,
        );
  const days = await getSetting<number>(tx, 'listing.validityDays');
  await sql(
    tx,
    `update listings set status = 'live', published_at = now(),
            expires_at = now() + make_interval(days => ?), updated_at = now() where id = ?`,
    [days, listingId],
  );
  await sql(
    tx,
    `insert into listing_activations (id, listing_id, seq, slot_type, starts_at)
     values (?, ?, ?, ?, now())`,
    [uuidv7(), listingId, seq, slot.type],
  );
  return {
    from: listing.status,
    ...(slot.unusedKey === undefined ? {} : { unusedKey: slot.unusedKey }),
  };
}

/** Ends the open live period, if any. */
export async function endActivation(tx: Em, listingId: string, reason: string): Promise<void> {
  await sql(
    tx,
    `update listing_activations set ends_at = now(), ended_reason = ?
      where listing_id = ? and ends_at is null`,
    [reason, listingId],
  );
}

export async function recordTransition(
  tx: Em,
  actorUserId: string | null,
  listingId: string,
  from: string,
  to: string,
  reason: string | null,
): Promise<void> {
  await sql(
    tx,
    `insert into state_transitions (id, entity_type, entity_id, from_state, to_state, actor_user_id, reason, created_at)
     values (?, 'listing', ?, ?, ?, ?, ?, now())`,
    [uuidv7(), listingId, from, to, actorUserId, reason],
  );
}
