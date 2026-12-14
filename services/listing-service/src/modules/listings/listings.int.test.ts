import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  sql,
  ValidationError,
  type Orm,
  type BlobStore,
} from '@hanu/service-kit';
import { setupServer } from 'msw/node';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createListingOrm } from '../../orm.js';
import {
  actor,
  catalogHandlers,
  DB_URL,
  deps,
  listingInput,
  OTHER_CITY,
  owner,
  PLOT,
  pro,
  truncateListing,
  BILLING,
  billingHandlers,
  resetBilling,
} from '../../test/testing.js';
import {
  createListing,
  deleteListing,
  getMyListing,
  listMyListings,
  submitListing,
  updateListing,
  type Seller,
} from './listings.service.js';

const net = setupServer(...billingHandlers, ...catalogHandlers);
let orm: Orm;

beforeAll(async () => {
  net.listen();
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

const create = (seller: Seller, overrides = {}) =>
  createListing(orm.em.fork(), seller, actor(seller.userId), deps, listingInput(overrides));

/** A photo row, enough for submit (uploads themselves are tested in media). */
async function withPhoto(listingId: string): Promise<void> {
  await sql(
    orm.em.fork(),
    `insert into listing_media (id, listing_id, kind, blob_name, content_type, bytes, created_at)
     values (gen_random_uuid(), ?, 'photo', 'x', 'image/jpeg', 1, now())`,
    [listingId],
  );
}

test('createListing, for an approved professional, saves a draft with slug, normalised area and dedupe hash', async () => {
  const seller = pro();

  const listing = await create(seller, { areaValue: '10', areaUnit: 'marla' });

  expect(listing).toMatchObject({ status: 'draft', areaNormalized: '2250', price: '8500000000' });
  expect(listing.slug).toMatch(/^3-bhk-flat-in-sector-70-[0-9a-f]{8}$/);
  const [row] = await sql<{ account_id: string; dedupe_hash: string | null }>(
    orm.em.fork(),
    'select account_id, dedupe_hash from listings',
  );
  expect(row?.account_id).toBe(seller.accountId);
  expect(row?.dedupe_hash).toMatch(/^[0-9a-f]{64}$/);
});

test('createListing, for an owner, saves it without an account, and a professional cannot see it', async () => {
  const seller = owner();

  const listing = await create(seller);

  await expect(getMyListing(orm.em.fork(), pro(), listing.id)).rejects.toBeInstanceOf(
    NotFoundError,
  );
  expect((await listMyListings(orm.em.fork(), seller, undefined)).data.map((l) => l.id)).toEqual([
    listing.id,
  ]);
});

test('createListing, for a professional whose profile is pending, returns 403', async () => {
  await expect(create(pro(undefined, 'pending'))).rejects.toBeInstanceOf(ForbiddenError);
});

test.each([
  [{ description: 'Lovely flat, call me on 98150 12345 for a visit today.' }, /body\/description/],
  [{ propertyTypeId: PLOT, attributes: { lift: true } }, /body\/attributes/],
  [{ cityId: OTHER_CITY }, /body\/localityId/],
  [{ areaUnit: 'acre' }, /body\/areaUnit/],
])('createListing, with bad input %j, returns 400 naming the field', async (overrides, field) => {
  await expect(create(owner(), overrides)).rejects.toThrow(field);
  await expect(create(owner(), overrides)).rejects.toBeInstanceOf(ValidationError);
});

test('submit then edit, for a live listing, sends it back to review and records each step', async () => {
  const seller = owner();
  const { id } = await create(seller);
  await withPhoto(id);
  await submitListing(orm.em.fork(), BILLING, seller, actor(seller.userId), id);
  await sql(
    orm.em.fork(),
    "update listings set status = 'live', published_at = now(), expires_at = now() + interval '60 days' where id = ?",
    [id],
  );

  const edited = await updateListing(
    orm.em.fork(),
    {} as BlobStore, // no public copies here
    seller,
    actor(seller.userId),
    deps,
    id,
    listingInput({ price: '9000000000' }),
  );

  expect(edited).toMatchObject({ status: 'pending_review', price: '9000000000' });
  const steps = await sql<{ step: string }>(
    orm.em.fork(),
    `select coalesce(from_state, '') || '>' || to_state as step from state_transitions
      where entity_id = ? order by created_at`,
    [id],
  );
  expect(steps.map((s) => s.step)).toEqual([
    '>draft',
    'draft>pending_review',
    'live>pending_review',
  ]);
});

test('submit and delete, for a listing already under review, return 409; for another seller, 404', async () => {
  const seller = owner();
  const { id } = await create(seller);
  await withPhoto(id);
  await submitListing(orm.em.fork(), BILLING, seller, actor(seller.userId), id);

  await expect(submitListing(orm.em.fork(), BILLING, seller, actor(), id)).rejects.toBeInstanceOf(
    ConflictError,
  );
  await expect(deleteListing(orm.em.fork(), seller, id)).rejects.toBeInstanceOf(ConflictError);
  await expect(deleteListing(orm.em.fork(), owner(), id)).rejects.toBeInstanceOf(NotFoundError);
});

test('deleteListing, for a draft, hides it from the seller', async () => {
  const seller = owner();
  const { id } = await create(seller);

  await deleteListing(orm.em.fork(), seller, id);

  expect((await listMyListings(orm.em.fork(), seller, undefined)).data).toEqual([]);
});

test('submitListing, for a draft without a photo, returns 409 asking for one', async () => {
  const seller = owner();
  const { id } = await create(seller);

  await expect(submitListing(orm.em.fork(), BILLING, seller, actor(), id)).rejects.toThrow(
    /at least one photo/,
  );
});
