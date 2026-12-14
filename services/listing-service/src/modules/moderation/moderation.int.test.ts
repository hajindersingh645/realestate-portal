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
  pro,
  truncateListing,
  BILLING,
  billing,
  billingHandlers,
  resetBilling,
} from '../../test/testing.js';
import {
  createListing,
  submitListing,
  updateListing,
  type Seller,
} from '../listings/listings.service.js';
import { addMedia, listMedia, reorderMedia } from '../media/media.service.js';
import {
  applyAccountStatus,
  countListingsForStaff,
  decideListing,
  expireListings,
  getListingForStaff,
  refreshListing,
} from './moderation.service.js';

const net = setupServer(...billingHandlers, ...catalogHandlers);
const blob = createBlobStore({
  connectionString:
    process.env.TEST_BLOB_CONNECTION_STRING ??
    'DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://127.0.0.1:10000/devstoreaccount1;',
  privateContainer: 'test-listing-private',
  publicContainer: 'test-listing-public',
});
const jpeg = () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from(randomUUID())]);
const staff = actor();
let orm: Orm;

beforeAll(async () => {
  net.listen();
  await blob.ensureContainers();
  orm = await createListingOrm(DB_URL, 'listing');
  await orm.migrator.up();
});

beforeEach(async () => {
  resetBilling();
  await truncateListing(orm.em.fork());
});

afterAll(async () => {
  net.close();
  await orm.close();
});

async function pending(seller: Seller = owner()): Promise<string> {
  const { id } = await createListing(
    orm.em.fork(),
    seller,
    actor(seller.userId),
    deps,
    listingInput(),
  );
  await addMedia(orm.em.fork(), blob, seller, actor(seller.userId), id, 'photo', jpeg());
  await submitListing(orm.em.fork(), BILLING, seller, actor(seller.userId), id);
  return id;
}
const decide = (id: string, action: 'approve' | 'reject' | 'hide' | 'remove', reason?: string) =>
  decideListing(orm.em.fork(), blob, BILLING, staff, id, action, reason);
const publicNames = async (id: string) =>
  (
    await sql<{ name: string | null }>(
      orm.em.fork(),
      'select public_blob_name as name from listing_media where listing_id = ?',
      [id],
    )
  ).map((r) => r.name);
async function exists(name: string): Promise<boolean> {
  try {
    await (await fetch(blob.publicUrl(name))).arrayBuffer();
    return (await fetch(blob.publicUrl(name))).ok;
  } catch {
    return false;
  }
}

test('decideListing approve, for a pending listing, goes live for 60 days, opens an owner activation, publishes photos and queues listing.approved', async () => {
  const seller = owner();
  const id = await pending(seller);

  const view = await decide(id, 'approve');

  expect(view.status).toBe('live');
  const days = (Date.parse(view.expiresAt ?? '') - Date.parse(view.publishedAt ?? '')) / 86_400_000;
  expect(Math.round(days)).toBe(60);
  const acts = await sql<{ seq: number; slot: string }>(
    orm.em.fork(),
    'select seq, slot_type as slot from listing_activations where listing_id = ?',
    [id],
  );
  expect(acts).toEqual([{ seq: 1, slot: 'owner' }]);
  const [name] = await publicNames(id);
  expect(name).toBeTruthy();
  expect(await exists(name ?? '')).toBe(true);
  const events = await sql<{ routing_key: string; exchange: string; payload: unknown }>(
    orm.em.fork(),
    `select routing_key, exchange, envelope->'payload' as payload from outbox_events
      where routing_key = ?`,
    [ROUTING_KEYS.listingApproved],
  );
  expect(events).toEqual([
    {
      routing_key: 'listing.approved',
      exchange: EXCHANGES.listing,
      payload: { listingId: id, sellerUserId: seller.userId, status: 'live', reason: null },
    },
  ]);
  expect(view.transitions.map((t) => t.toStatus)).toEqual(['draft', 'pending_review', 'live']);
});

test('decideListing reject, without a reason, throws ValidationError and leaves it pending', async () => {
  const id = await pending();

  await expect(decide(id, 'reject', ' ')).rejects.toBeInstanceOf(ValidationError);

  expect((await getListingForStaff(orm.em.fork(), id)).status).toBe('pending_review');
});

test('decideListing reject, with a reason, shows the reason to the seller and keeps photos private', async () => {
  const id = await pending();

  const view = await decide(id, 'reject', 'Blurry photos');

  expect(view).toMatchObject({ status: 'rejected', rejectReason: 'Blurry photos' });
  expect(await publicNames(id)).toEqual([null]);
});

test('decideListing hide, on a live listing, ends the activation and deletes the public copies', async () => {
  const id = await pending();
  await decide(id, 'approve');
  const [name] = await publicNames(id);

  const view = await decide(id, 'hide', 'Wrong price');

  expect(view.status).toBe('hidden');
  expect(await publicNames(id)).toEqual([null]);
  expect(await exists(name ?? '')).toBe(false);
  const [act] = await sql<{ ended_reason: string }>(
    orm.em.fork(),
    'select ended_reason from listing_activations where listing_id = ?',
    [id],
  );
  expect(act?.ended_reason).toBe('hidden');
});

test('updateListing, on a live listing, sends it back to review and deletes the public copies', async () => {
  const seller = owner();
  const id = await pending(seller);
  await decide(id, 'approve');
  const [name] = await publicNames(id);

  const view = await updateListing(
    orm.em.fork(),
    blob,
    seller,
    actor(seller.userId),
    deps,
    id,
    listingInput({ price: '9000000000' }),
  );

  expect(view.status).toBe('pending_review');
  expect(await publicNames(id)).toEqual([null]);
  expect(await exists(name ?? '')).toBe(false);
});

test('reorderMedia, on a live listing, sends it back to review and deletes the public copies', async () => {
  const seller = owner();
  const id = await pending(seller);
  await decide(id, 'approve');
  const [name] = await publicNames(id);
  const ids = (await listMedia(orm.em.fork(), id)).map((m) => m.id);

  await reorderMedia(orm.em.fork(), blob, seller, actor(seller.userId), id, ids);

  expect(await publicNames(id)).toEqual([null]);
  expect(await exists(name ?? '')).toBe(false);
});

test('decideListing approve, twice, throws ConflictError the second time', async () => {
  const id = await pending();
  await decide(id, 'approve');

  await expect(decide(id, 'approve')).rejects.toBeInstanceOf(ConflictError);
});

test('expireListings, for a live listing past its expiry, expires it once; refresh brings it back with activation 2', async () => {
  const seller = owner();
  const id = await pending(seller);
  await decide(id, 'approve');
  await sql(
    orm.em.fork(),
    `update listings set expires_at = now() - interval '1 minute' where id = ?`,
    [id],
  );

  expect(await expireListings(orm.em.fork())).toBe(1);
  expect(await expireListings(orm.em.fork())).toBe(0);
  expect(await publicNames(id)).toEqual([expect.any(String)]); // the hourly reconcile removes them
  const refreshed = await refreshListing(
    orm.em.fork(),
    blob,
    BILLING,
    seller,
    actor(seller.userId),
    id,
  );

  expect(refreshed.status).toBe('live');
  const acts = await sql<{ seq: number; ended_reason: string | null }>(
    orm.em.fork(),
    'select seq, ended_reason from listing_activations where listing_id = ? order by seq',
    [id],
  );
  expect(acts).toEqual([
    { seq: 1, ended_reason: 'expired' },
    { seq: 2, ended_reason: null },
  ]);
});

test('refreshListing, on a live listing, throws ConflictError', async () => {
  const seller = owner();
  const id = await pending(seller);
  await decide(id, 'approve');

  await expect(
    refreshListing(orm.em.fork(), blob, BILLING, seller, actor(seller.userId), id),
  ).rejects.toBeInstanceOf(ConflictError);
});

test('applyAccountStatus, suspended then approved, pauses the live listing, unpublishes, then restores it; repeats are no-ops', async () => {
  const seller = pro();
  const id = await pending(seller);
  await decide(id, 'approve');

  await applyAccountStatus(orm.em.fork(), blob, seller.accountId ?? '', 'suspended');
  await applyAccountStatus(orm.em.fork(), blob, seller.accountId ?? '', 'suspended');
  const paused = await getListingForStaff(orm.em.fork(), id);
  await applyAccountStatus(orm.em.fork(), blob, seller.accountId ?? '', 'approved');

  expect(paused.status).toBe('paused');
  expect(paused.media).toHaveLength(1);
  const view = await getListingForStaff(orm.em.fork(), id);
  expect(view.status).toBe('live');
  expect(await publicNames(id)).toEqual([expect.any(String)]);
  expect(view.transitions.map((t) => t.toStatus)).toEqual([
    'draft',
    'pending_review',
    'live',
    'paused',
    'live',
  ]);
});

test('countListingsForStaff, with drafts and pending listings, counts all but drafts', async () => {
  await pending();
  await createListing(orm.em.fork(), owner(), actor(), deps, listingInput());

  const counts = await countListingsForStaff(orm.em.fork(), undefined);

  expect(counts).toMatchObject({ pending_review: 1, live: 0, all: 1 });
});

const slots = async (id: string) =>
  (
    await sql<{ slot: string }>(
      orm.em.fork(),
      'select slot_type as slot from listing_activations where listing_id = ? order by seq',
      [id],
    )
  ).map((r) => r.slot);
const status = async (id: string) => (await getListingForStaff(orm.em.fork(), id)).status;

test('approve, at the last plan slot twice at once, gives one the slot and charges the other', async () => {
  const seller = pro();
  const [a, b] = [await pending(seller), await pending(seller)];
  billing.activeListings = 1;

  await Promise.all([decide(a, 'approve'), decide(b, 'approve')]);

  expect([...(await slots(a)), ...(await slots(b))].sort()).toEqual(['plan', 'points']);
  expect(billing.charges).toHaveLength(1);
});

test('approve, with no free slot and too few points, answers 402 and stays pending', async () => {
  const id = await pending(pro());
  Object.assign(billing, { activeListings: 0, charge: 'declined' });

  await expect(decide(id, 'approve')).rejects.toMatchObject({
    code: 'INSUFFICIENT_POINTS',
    httpStatus: 402,
  });

  expect(await status(id)).toBe('pending_review');
  expect(await slots(id)).toEqual([]);
});

test('approve, while billing is down, leaves it pending; the retry uses the same charge key', async () => {
  const id = await pending(pro());
  Object.assign(billing, { activeListings: 0, charge: 'down' });
  await expect(decide(id, 'approve')).rejects.toMatchObject({ httpStatus: 503 });
  expect(await status(id)).toBe('pending_review');

  billing.charge = 'applied';
  await decide(id, 'approve');

  expect(billing.charges).toEqual([`listing:${id}:1`, `listing:${id}:1`]);
  expect(await slots(id)).toEqual(['points']);
});

test('a plan slot taken after a lost charge answer gives that key back', async () => {
  const id = await pending(pro());

  await decide(id, 'approve');

  expect(await slots(id)).toEqual(['plan']);
  expect(billing.refunds).toEqual([`listing:${id}:1`]);
});

test('approve, for a seller whose plan lapsed after submitting, answers NO_SUBSCRIPTION', async () => {
  const id = await pending(pro());
  billing.subscribed = false;

  await expect(decide(id, 'approve')).rejects.toMatchObject({ code: 'NO_SUBSCRIPTION' });

  expect(await status(id)).toBe('pending_review');
});

test('submit, for a professional without a plan, answers 402; an owner needs none', async () => {
  billing.subscribed = false;

  await expect(pending(pro())).rejects.toMatchObject({ code: 'NO_SUBSCRIPTION', httpStatus: 402 });
  await expect(pending(owner())).resolves.toBeDefined();
});

test('approve, for an owner who already has a live listing, is refused until it ends', async () => {
  const seller = owner();
  const [a, b] = [await pending(seller), await pending(seller)];
  await decide(a, 'approve');

  await expect(decide(b, 'approve')).rejects.toMatchObject({ code: 'OWNER_LIMIT' });

  await decide(a, 'remove', 'Sold already');
  await decide(b, 'approve');
  expect(await slots(b)).toEqual(['owner']);
});

test('refresh, for a professional, takes a slot again for the new period', async () => {
  const seller = pro();
  const id = await pending(seller);
  await decide(id, 'approve');
  await sql(orm.em.fork(), "update listings set expires_at = now() - interval '1 day'");
  await expireListings(orm.em.fork());
  billing.activeListings = 0;

  await refreshListing(orm.em.fork(), blob, BILLING, seller, actor(seller.userId), id);

  expect(billing.charges).toEqual([`listing:${id}:2`]);
  expect(await slots(id)).toEqual(['plan', 'points']);
});

const reprice = (seller: Seller, id: string) =>
  updateListing(
    orm.em.fork(),
    blob,
    seller,
    actor(seller.userId),
    deps,
    id,
    listingInput({ price: '9000000000' }),
  );
const expiry = async (id: string) => (await getListingForStaff(orm.em.fork(), id)).expiresAt ?? '';

test('approve, after editing a live listing at the plan limit, reuses its slot and expiry without charging', async () => {
  const seller = pro();
  const id = await pending(seller);
  billing.activeListings = 1;
  await decide(id, 'approve');
  const before = await expiry(id);
  await reprice(seller, id);
  Object.assign(billing, { subscribed: false, charge: 'declined' });

  await decide(id, 'approve');

  expect(await status(id)).toBe('live');
  expect(await slots(id)).toEqual(['plan']);
  expect(billing.charges).toEqual([]);
  expect(await expiry(id)).toBe(before);
});

test('approve, after the edited listing ran past its expiry, ends the old period and takes a new slot', async () => {
  const seller = pro();
  const id = await pending(seller);
  billing.activeListings = 1;
  await decide(id, 'approve');
  await reprice(seller, id);
  await sql(orm.em.fork(), "update listings set expires_at = now() - interval '1 day'");

  await decide(id, 'approve');

  expect(await slots(id)).toEqual(['plan', 'plan']);
  const open = await sql(
    orm.em.fork(),
    'select 1 from listing_activations where listing_id = ? and ends_at is null',
    [id],
  );
  expect(open).toHaveLength(1);
});
