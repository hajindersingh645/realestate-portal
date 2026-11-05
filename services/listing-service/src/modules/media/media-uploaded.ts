import type { EventEnvelope } from '@hanu/contracts';
import { sql, type BlobStore, type Em } from '@hanu/service-kit';
import { createHash } from 'node:crypto';
import { flagDuplicates } from './media.service.js';

/**
 * After an upload: hash the file off the request path, then look for duplicates. A photo deleted
 * since is skipped; running twice writes the same hash and no second flag.
 */
export async function handleMediaUploaded(
  em: Em,
  blob: BlobStore,
  envelope: EventEnvelope<{ mediaId: string; listingId: string }>,
): Promise<void> {
  const { mediaId, listingId } = envelope.payload;
  const [media] = await sql<{ blobName: string }>(
    em,
    'select blob_name as "blobName" from listing_media where id = ?',
    [mediaId],
  );
  if (media === undefined) return;
  const hash = createHash('sha256');
  for await (const chunk of await blob.read(media.blobName)) hash.update(chunk as Uint8Array);
  await sql(em, 'update listing_media set content_hash = ? where id = ?', [
    hash.digest('hex'),
    mediaId,
  ]);
  await flagDuplicates(em, listingId);
}
