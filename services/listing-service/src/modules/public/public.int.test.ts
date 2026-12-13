import { createBlobStore, NotFoundError, type Orm } from '@hanu/service-kit';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createListingOrm } from '../../orm.js';
import {
  actor,
  catalogHandlers,
  CITY,
  DB_URL,
  deps,
  FLAT,
  IDENTITY,
  listingInput,
  OTHER_CITY,
  owner,
  pro,
  truncateListing,
  BILLING,
  billing,
  billingHandlers,
  resetBilling,
} from '../../test/testing.js';
import { createListing, submitListing, type Seller } from '../listings/listings.service.js';
import { addMedia } from '../media/media.service.js';
import { decideListing } from '../moderation/moderation.service.js';
import { listMyEnquiries, sendEnquiry } from '../enquiries/enquiries.service.js';
import { countPublicListings, getPublicListing, listPublicListings } from './public.service.js';

const BUYER = randomUUID();
const net = setupServer(
  ...billingHandlers,
  ...catalogHandlers,
  http.get(`${IDENTITY}/internal/accounts`, () =>
    HttpResponse.json({ data: [{ slug: 'sharma-realty', displayName: 'Sharma Realty' }] }),
  ),
  http.get(`${IDENTITY}/internal/users`, () =>
    HttpResponse.json({ data: [{ id: BUYER, name: 'Asha', phone: '+919815012345' }] }),
  ),
);
const blob = createBlobStore({
  connectionString:
    process.env.TEST_BLOB_CONNECTION_STRING ??
    'DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://127.0.0.1:10000/devstoreaccount1;',
  privateContainer: 'test-listing-private',
  publicContainer: 'test-listing-public',
});
const jpeg = () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from(randomUUID())]);
const TZ = 'Asia/Kolkata';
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

async function submitted(
  seller: Seller,
  input = listingInput(),
): Promise<{ id: string; slug: string }> {
  const { id, slug } = await createListing(
    orm.em.fork(),
    seller,
    actor(seller.userId),
    deps,
    input,
  );
  await addMedia(orm.em.fork(), blob, seller, actor(seller.userId), id, 'photo', jpeg());
  await submitListing(orm.em.fork(), BILLING, seller, actor(seller.userId), id);
  return { id, slug };
}
async function live(seller: Seller = owner(), input = listingInput()) {
  const made = await submitted(seller, input);
  await decideListing(orm.em.fork(), blob, BILLING, actor(), made.id, 'approve', undefined);
  return made;
}

test('listPublicListings, with filters, returns only matching live listings with a cover URL', async () => {
  const mine = await live(owner());
  await live(pro(), listingInput({ purpose: 'rent' }));
  await submitted(owner());

  const inCity = await listPublicListings(orm.em.fork(), blob, { cityId: CITY, purpose: 'sale' });
  const elsewhere = await listPublicListings(orm.em.fork(), blob, { cityId: OTHER_CITY });
  const owners = await listPublicListings(orm.em.fork(), blob, { sellerKind: 'owner' });
  const tooCheap = await listPublicListings(orm.em.fork(), blob, { priceMax: '1' });

  expect(inCity.data.map((l) => l.id)).toEqual([mine.id]);
  expect(inCity.data[0]?.coverUrl).toContain('test-listing-public');
  expect(owners.data.map((l) => l.id)).toEqual([mine.id]);
  expect(tooCheap.data).toEqual([]);
  expect(elsewhere.data).toEqual([]);
});

test('countPublicListings and propertyTypeIds, with the list filters, count only matching live listings', async () => {
  await live(owner());
  await live(pro(), listingInput({ purpose: 'rent' }));
  await submitted(owner());
  const count = (f: Parameters<typeof countPublicListings>[1]) =>
    countPublicListings(orm.em.fork(), f);

  const anyType = await listPublicListings(orm.em.fork(), blob, {
    propertyTypeIds: `${randomUUID()},${FLAT}`,
  });

  expect(await count({ cityId: CITY })).toEqual({ count: 2, more: false });
  expect(await count({ cityId: CITY, purpose: 'sale' })).toEqual({ count: 1, more: false });
  expect(await count({ propertyTypeIds: `${randomUUID()},${FLAT}` })).toEqual({
    count: 2,
    more: false,
  });
  expect(await count({ propertyTypeIds: randomUUID() })).toEqual({ count: 0, more: false });
  expect(anyType.data).toHaveLength(2);
});

test('getPublicListing, for a professional listing, names the account and has no ids of people', async () => {
  const { slug } = await live(pro());

  const listing = await getPublicListing(orm.em.fork(), blob, IDENTITY, BILLING, slug);

  expect(listing.seller).toEqual({
    kind: 'account',
    slug: 'sharma-realty',
    displayName: 'Sharma Realty',
  });
  expect(listing.photos).toHaveLength(1);
  expect(JSON.stringify(listing)).not.toMatch(/accountId|createdBy|phone/);
});

test('getPublicListing, for a listing still in review, throws NotFoundError', async () => {
  const { slug } = await submitted(owner());

  await expect(
    getPublicListing(orm.em.fork(), blob, IDENTITY, BILLING, slug),
  ).rejects.toBeInstanceOf(NotFoundError);
});

test('sendEnquiry, twice on the same day, returns the same row; the seller sees it with the buyer contact', async () => {
  const seller = owner();
  const { id } = await live(seller);

  const first = await sendEnquiry(orm.em.fork(), BILLING, BUYER, id, 'Is it available?', TZ);
  const second = await sendEnquiry(orm.em.fork(), BILLING, BUYER, id, 'Hello again', TZ);
  const inbox = await listMyEnquiries(orm.em.fork(), IDENTITY, seller, undefined);

  expect(second.id).toBe(first.id);
  expect(inbox.data).toEqual([
    expect.objectContaining({ id: first.id, buyerName: 'Asha', buyerPhone: '+919815012345' }),
  ]);
  expect(inbox.contactsUnavailable).toBe(false);
});

test('sendEnquiry, on a listing that is not live, throws NotFoundError', async () => {
  const { id } = await submitted(owner());

  await expect(sendEnquiry(orm.em.fork(), BILLING, BUYER, id, 'Hi', TZ)).rejects.toBeInstanceOf(
    NotFoundError,
  );
});

test('listMyEnquiries, with identity down, returns the enquiries without contacts', async () => {
  const seller = owner();
  const { id } = await live(seller);
  await sendEnquiry(orm.em.fork(), BILLING, BUYER, id, 'Hi', TZ);
  net.use(http.get(`${IDENTITY}/internal/users`, () => HttpResponse.error()));

  const inbox = await listMyEnquiries(orm.em.fork(), IDENTITY, seller, undefined);

  expect(inbox.contactsUnavailable).toBe(true);
  expect(inbox.data[0]).toMatchObject({ buyerName: null, buyerPhone: null });
});

test('a lapsed seller: the listing stays public without an enquiry form and takes no enquiry', async () => {
  const account = await live(pro());
  const own = await live(owner());
  billing.subscribed = false;

  const shown = await getPublicListing(orm.em.fork(), blob, IDENTITY, BILLING, account.slug);
  const private_ = await getPublicListing(orm.em.fork(), blob, IDENTITY, BILLING, own.slug);

  expect([shown.enquiries, private_.enquiries]).toEqual([false, true]);
  await expect(
    sendEnquiry(orm.em.fork(), BILLING, BUYER, account.id, 'Hi', TZ),
  ).rejects.toMatchObject({ code: 'ENQUIRIES_CLOSED', httpStatus: 409 });
});
