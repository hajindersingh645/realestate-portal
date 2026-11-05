import { AppError, getSetting, sql, uuidv7, type BlobStore, type Em } from '@hanu/service-kit';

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

/** 409 while `listing.activation.free` is off: Phase 4 sells activations instead. */
export class ActivationsUnavailableError extends AppError {
  constructor() {
    super('ACTIVATIONS_UNAVAILABLE', 'Plans open soon', 409);
  }
}

/**
 * A new live period: `expires_at` from `listing.validityDays`, and an activation row numbered
 * after the last one. PHASE 4: delete the free path and `listing.activation.free`; charge a slot.
 */
export async function activate(
  tx: Em,
  listingId: string,
  from: string[],
): Promise<string | undefined> {
  if (!(await getSetting<boolean>(tx, 'listing.activation.free'))) {
    throw new ActivationsUnavailableError();
  }
  const days = await getSetting<number>(tx, 'listing.validityDays');
  const [moved] = await sql<{ from: string }>(
    tx,
    `update listings l set status = 'live', published_at = now(),
            expires_at = now() + make_interval(days => ?), updated_at = now()
       from listings old
      where l.id = old.id and l.id = ? and l.deleted_at is null and l.status = any(?::text[])
      returning old.status as from`,
    [days, listingId, `{${from.join(',')}}`],
  );
  if (moved === undefined) return undefined;
  await sql(
    tx,
    `insert into listing_activations (id, listing_id, seq, slot_type, starts_at)
     select ?, ?, coalesce(max(seq), 0) + 1, 'free', now() from listing_activations where listing_id = ?`,
    [uuidv7(), listingId, listingId],
  );
  return moved.from;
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
