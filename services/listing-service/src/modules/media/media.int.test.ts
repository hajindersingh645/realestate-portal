import { EXCHANGES, ROUTING_KEYS } from '@hanu/contracts';
import { ConflictError, createBlobStore, sql, ValidationError, type Orm } from '@hanu/service-kit';
import { setupServer } from 'msw/node';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createListingOrm } from '../../orm.js';
import {
  actor,
  catalogHandlers,
  DB_URL,
  deps,
  listingInput,
  owner,
  truncateListing,
} from '../../test/testing.js';
import { createListing, type Seller } from '../listings/listings.service.js';
import { handleMediaUploaded } from './media-uploaded.js';
import { addMedia, listMedia, removeMedia, reorderMedia } from './media.service.js';

const net = setupServer(...catalogHandlers);
const blob = createBlobStore({
  connectionString:
    process.env.TEST_BLOB_CONNECTION_STRING ??
    'DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://127.0.0.1:10000/devstoreaccount1;',
  privateContainer: 'test-listing-private',
  publicContainer: 'test-listing-public',
});
const JPEG = Buffer.from([
  0xff,
  0xd8,
  0xff,
  0xe0,
  ...randomUUID()
    .split('')
    .map((c) => c.charCodeAt(0)),
]);
let orm: Orm;

beforeAll(async () => {
  net.listen();
  await blob.ensureContainers();
  orm = await createListingOrm(DB_URL, 'listing');
  await orm.migrator.up();
});

beforeEach(async () => {
  await truncateListing(orm.em.fork());
});

afterAll(async () => {
  net.close();
  await orm.close();
});

async function draft(seller: Seller): Promise<string> {
  const { id } = await createListing(orm.em.fork(), seller, actor(), deps, listingInput());
  return id;
}
const add = (seller: Seller, id: string, bytes = JPEG, kind: 'photo' | 'floor_plan' = 'photo') =>
  addMedia(orm.em.fork(), blob, seller, actor(seller.userId), id, kind, bytes);

test('addMedia, for a JPEG, stores it privately, in order, and queues the hashing event', async () => {
  const seller = owner();
  const id = await draft(seller);

  const first = await add(seller, id);
  const second = await add(seller, id);

  expect([first.sort, second.sort]).toEqual([0, 1]);
  expect(first.contentType).toBe('image/jpeg');
  const [event] = await sql<{ exchange: string; routing_key: string }>(
    orm.em.fork(),
    'select exchange, routing_key from outbox_events limit 1',
  );
  expect(event).toEqual({
    exchange: EXCHANGES.listing,
    routing_key: ROUTING_KEYS.listingMediaUploaded,
  });
  const [row] = await sql<{ public_blob_name: string | null }>(
    orm.em.fork(),
    'select public_blob_name from listing_media limit 1',
  );
  expect(row?.public_blob_name).toBeNull();
});

test('addMedia, for text named like a photo, returns 400 and stores nothing', async () => {
  const seller = owner();
  const id = await draft(seller);

  await expect(add(seller, id, Buffer.from('not an image'))).rejects.toBeInstanceOf(
    ValidationError,
  );

  expect(await listMedia(orm.em.fork(), id)).toEqual([]);
});

test('addMedia, for a 6th floor plan uploaded at the same time as the 5th, lets only one in', async () => {
  const seller = owner();
  const id = await draft(seller);
  for (let i = 0; i < 4; i++) await add(seller, id, JPEG, 'floor_plan');

  const results = await Promise.allSettled([
    add(seller, id, JPEG, 'floor_plan'),
    add(seller, id, JPEG, 'floor_plan'),
  ]);

  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  const failed = results.find((r) => r.status === 'rejected');
  expect(failed?.status === 'rejected' && failed.reason).toBeInstanceOf(ConflictError);
  expect(await listMedia(orm.em.fork(), id)).toHaveLength(5);
});

test('addMedia, on a live listing, sends it back to review', async () => {
  const seller = owner();
  const id = await draft(seller);
  await sql(
    orm.em.fork(),
    "update listings set status = 'live', published_at = now(), expires_at = now() + interval '1 day'",
  );

  await add(seller, id);

  const [row] = await sql<{ status: string }>(orm.em.fork(), 'select status from listings');
  expect(row?.status).toBe('pending_review');
});

test('reorder and remove, for the seller, change the order and delete the photo', async () => {
  const seller = owner();
  const id = await draft(seller);
  const a = await add(seller, id);
  const b = await add(seller, id);

  const reordered = await reorderMedia(orm.em.fork(), blob, seller, actor(), id, [b.id, a.id]);
  await removeMedia(orm.em.fork(), blob, seller, actor(), id, b.id);

  expect(reordered.map((m) => m.id)).toEqual([b.id, a.id]);
  expect((await listMedia(orm.em.fork(), id)).map((m) => m.id)).toEqual([a.id]);
});

test('handleMediaUploaded, for a photo matching another seller live listing at the same address, flags it once', async () => {
  const theirs = await draft(owner());
  const mine = owner();
  const id = await draft(mine);
  const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]);
  await sql(
    orm.em.fork(),
    "update listings set status = 'live', published_at = now(), expires_at = now() + interval '1 day' where id = ?",
    [theirs],
  );
  await sql(
    orm.em.fork(),
    `insert into listing_media (id, listing_id, kind, blob_name, content_type, bytes, content_hash, created_at)
     values (gen_random_uuid(), ?, 'photo', 'x', 'image/jpeg', 7, encode(sha256(?::bytea), 'hex'), now())`,
    [theirs, photo],
  );
  const added = await add(mine, id, photo);
  const envelope = {
    eventId: randomUUID(),
    timestamp: '',
    producer: 'listing-service',
    payload: { mediaId: added.id, listingId: id },
  };

  await handleMediaUploaded(orm.em.fork(), blob, envelope);
  await handleMediaUploaded(orm.em.fork(), blob, envelope);

  const flags = await sql<{ matched_listing_id: string }>(
    orm.em.fork(),
    "select matched_listing_id from listing_flags where kind = 'duplicate'",
  );
  expect(flags).toEqual([{ matched_listing_id: theirs }]);
});
