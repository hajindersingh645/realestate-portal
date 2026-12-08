import { EXCHANGES, ROUTING_KEYS, type ListingMediaKind } from '@hanu/contracts';
import {
  AppError,
  ConflictError,
  getSetting,
  NotFoundError,
  outboxAdd,
  sniffImage,
  sql,
  uuidv7,
  ValidationError,
  type Actor,
  type BlobStore,
  type Em,
} from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { Seller } from '../listings/index.js';
import { syncPublication } from '../moderation/publish.js';

class TooLargeError extends AppError {
  constructor(max: number) {
    super('TOO_LARGE', `A file can be at most ${String(Math.floor(max / 1048576))} MB`, 413);
  }
}

export interface MediaView {
  id: string;
  kind: ListingMediaKind;
  contentType: string;
  sort: number;
}

/** The seller's listing, locked, if it can take changes now; a live one goes back to staff. */
async function lockEditable(
  tx: Em,
  seller: Seller,
  actor: Actor,
  listingId: string,
): Promise<void> {
  const owned =
    seller.accountId === undefined
      ? ['account_id is null and created_by = ?', seller.userId]
      : ['account_id = ?', seller.accountId];
  const [row] = await sql<{ status: string }>(
    tx,
    `select status from listings where id = ? and ${String(owned[0])} and deleted_at is null for update`,
    [listingId, owned[1]],
  );
  if (row === undefined) throw new NotFoundError('Listing not found');
  if (!['draft', 'rejected', 'pending_review', 'live'].includes(row.status)) {
    throw new ConflictError(`A ${row.status} listing cannot be changed now`);
  }
  if (row.status === 'live') {
    await sql(
      tx,
      `update listings set status = 'pending_review', submitted_at = now(), updated_at = now() where id = ?`,
      [listingId],
    );
    await sql(
      tx,
      `insert into state_transitions (id, entity_type, entity_id, from_state, to_state, actor_user_id, created_at)
       values (?, 'listing', ?, 'live', 'pending_review', ?, now())`,
      [uuidv7(), listingId, actor.userId],
    );
  }
}

/**
 * Stores one photo or floor plan privately. The type comes from the bytes; the size and count
 * limits are settings, and the count is checked by the insert itself under the listing's lock.
 */
export async function addMedia(
  em: Em,
  blob: BlobStore,
  seller: Seller,
  actor: Actor,
  listingId: string,
  kind: ListingMediaKind,
  bytes: Buffer,
): Promise<MediaView> {
  const maxBytes = await getSetting<number>(em, 'listing.media.maxBytes');
  if (bytes.length > maxBytes) throw new TooLargeError(maxBytes);
  const contentType = sniffImage(bytes);
  if (contentType === null) throw new ValidationError('body must be a JPEG, PNG or WebP image');
  const max = await getSetting<number>(
    em,
    kind === 'photo' ? 'listing.media.maxPhotos' : 'listing.media.maxFloorPlans',
  );
  const id = randomUUID();
  const blobName = `listings/${listingId}/${id}`;
  // Upload first, outside the lock; a refused insert removes the blob again.
  await blob.put(blobName, bytes, contentType);
  let added: MediaView;
  try {
    added = await em.transactional(async (tx) => {
      await lockEditable(tx, seller, actor, listingId);
      const [row] = await sql<MediaView>(
        tx,
        `insert into listing_media (id, listing_id, kind, blob_name, content_type, bytes, sort, created_at)
         select ?, ?, ?, ?, ?, ?, coalesce(max(sort) + 1, 0), now() from listing_media
          where listing_id = ? and kind = ?
         having count(*) < ?
         returning id, kind, content_type as "contentType", sort`,
        [id, listingId, kind, blobName, contentType, bytes.length, listingId, kind, max],
      );
      if (row === undefined) {
        throw new ConflictError(
          `A listing can have at most ${String(max)} ${kind === 'photo' ? 'photos' : 'floor plans'}`,
        );
      }
      await outboxAdd(tx, {
        exchange: EXCHANGES.listing,
        routingKey: ROUTING_KEYS.listingMediaUploaded,
        producer: actor.service,
        payload: { mediaId: id, listingId },
      });
      return row;
    });
  } catch (error) {
    await blob.remove(blobName);
    throw error;
  }
  await syncPublication(em, blob, listingId);
  return added;
}

export async function listMedia(em: Em, listingId: string): Promise<MediaView[]> {
  return await sql<MediaView>(
    em,
    `select id, kind, content_type as "contentType", sort from listing_media
      where listing_id = ? order by kind, sort`,
    [listingId],
  );
}

export async function removeMedia(
  em: Em,
  blob: BlobStore,
  seller: Seller,
  actor: Actor,
  listingId: string,
  mediaId: string,
): Promise<void> {
  const removed = await em.transactional(async (tx) => {
    await lockEditable(tx, seller, actor, listingId);
    const [row] = await sql<{ blobName: string; publicName: string | null }>(
      tx,
      `delete from listing_media where id = ? and listing_id = ?
       returning blob_name as "blobName", public_blob_name as "publicName"`,
      [mediaId, listingId],
    );
    if (row === undefined) throw new NotFoundError('Photo not found');
    return row;
  });
  await blob.remove(removed.blobName);
  if (removed.publicName !== null) await blob.unpublish(removed.publicName);
  await syncPublication(em, blob, listingId);
}

/** New order of one kind: `ids` from first to last; ids of another listing are ignored. */
export async function reorderMedia(
  em: Em,
  blob: BlobStore,
  seller: Seller,
  actor: Actor,
  listingId: string,
  ids: string[],
): Promise<MediaView[]> {
  await em.transactional(async (tx) => {
    await lockEditable(tx, seller, actor, listingId);
    await sql(
      tx,
      `update listing_media m set sort = o.n - 1
         from unnest(?::uuid[]) with ordinality as o(id, n)
        where m.id = o.id and m.listing_id = ?`,
      [`{${ids.join(',')}}`, listingId],
    );
  });
  await syncPublication(em, blob, listingId);
  return await listMedia(em, listingId);
}

/** The private file, for its seller only. */
export async function readMyMedia(
  em: Em,
  blob: BlobStore,
  seller: Seller,
  listingId: string,
  mediaId: string,
): Promise<{ contentType: string; body: Readable }> {
  const owned =
    seller.accountId === undefined
      ? ['l.account_id is null and l.created_by = ?', seller.userId]
      : ['l.account_id = ?', seller.accountId];
  const [row] = await sql<{ blobName: string; contentType: string }>(
    em,
    `select m.blob_name as "blobName", m.content_type as "contentType"
       from listing_media m join listings l on l.id = m.listing_id
      where m.id = ? and l.id = ? and ${String(owned[0])} and l.deleted_at is null`,
    [mediaId, listingId, owned[1]],
  );
  if (row === undefined) throw new NotFoundError('Photo not found');
  return { contentType: row.contentType, body: await blob.read(row.blobName) };
}

/**
 * A likely duplicate: same normalised address and locality, and at least one identical photo,
 * as another seller's live listing. Inserted once per pair, so it can run any number of times.
 */
export async function flagDuplicates(em: Em, listingId: string): Promise<number> {
  const rows = await sql(
    em,
    `insert into listing_flags (id, listing_id, kind, matched_listing_id, status, created_at)
     select gen_random_uuid(), l.id, 'duplicate', o.id, 'open', now()
       from listings l
       join listings o on o.dedupe_hash = l.dedupe_hash and o.id <> l.id and o.status = 'live'
                      and o.deleted_at is null
                      and coalesce(o.account_id, o.created_by) <> coalesce(l.account_id, l.created_by)
      where l.id = ?
        and exists (select 1 from listing_media a join listing_media b on b.content_hash = a.content_hash
                     where a.listing_id = l.id and b.listing_id = o.id)
     on conflict (listing_id, matched_listing_id) where kind = 'duplicate' do nothing
     returning id`,
    [listingId],
  );
  return rows.length;
}
