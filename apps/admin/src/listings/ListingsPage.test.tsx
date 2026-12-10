import { useSession } from '@hanu/web-kit';
import { fakeToken, http, HttpResponse, server, TEST_USER } from '@hanu/web-kit/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { renderApp } from '../test/render';
import type { ListingCounts, ListingDetail, ListingRow } from './listings-api';

const ID = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c06';
const OTHER = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c07';
const CITY = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01';
const FLAT = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c04';
const BASE = '/api/v1/listing/admin/listings';
const row: ListingRow = {
  id: ID,
  status: 'pending_review',
  title: '3 BHK flat in Sector 70',
  purpose: 'sale',
  propertyTypeId: FLAT,
  cityId: CITY,
  sellerKind: 'owner',
  accountId: null,
  createdBy: 'u1',
  openFlags: 1,
  submittedAt: '2026-11-05T07:00:00.000Z',
  createdAt: '2026-11-05T06:00:00.000Z',
};
const detail = (overrides: Partial<ListingDetail> = {}): ListingDetail => {
  const base: Omit<ListingRow, 'openFlags'> & { openFlags?: number } = { ...row };
  delete base.openFlags;
  return {
    ...base,
    description: 'Sunny corner flat on the 4th floor, near the market.',
    price: '8500000000',
    priceNegotiable: true,
    localityId: null,
    projectName: null,
    address: 'Tower B',
    bedrooms: 3,
    areaValue: '1650',
    areaUnit: 'sqft',
    attributes: { floor: 4 },
    amenities: ['lift'],
    projectLicenseNumber: null,
    publishedAt: null,
    expiresAt: null,
    media: [{ id: 'm1', kind: 'photo', contentType: 'image/png', sort: 0 }],
    transitions: [],
    flags: [
      {
        id: 'f1',
        kind: 'duplicate',
        matchedListingId: OTHER,
        status: 'open',
        createdAt: row.createdAt,
      },
    ],
    ...overrides,
  };
};
const COUNTS: ListingCounts = {
  pending_review: 1,
  rejected: 0,
  live: 2,
  expired: 0,
  paused: 0,
  hidden: 0,
  removed: 0,
  all: 3,
};

function setup(counts = COUNTS, rows: ListingRow[] = [row]): string[] {
  useSession
    .getState()
    .signIn({ accessToken: fakeToken(['admin.listing.moderate']), user: TEST_USER });
  const seen: string[] = [];
  server.use(
    http.get('/api/v1/catalog/reference', () =>
      HttpResponse.json({
        platform: { currency: 'INR', locale: 'en-IN' },
        locations: [{ id: CITY, name: 'Mohali' }],
        propertyTypes: [{ id: FLAT, name: 'Flat' }],
      }),
    ),
    http.get(`${BASE}/counts`, () => HttpResponse.json(counts)),
    http.get(BASE, ({ request }) => {
      seen.push(new URL(request.url).search);
      return HttpResponse.json({ data: rows, nextCursor: null });
    }),
    http.get(
      `${BASE}/${ID}/media/m1`,
      () => new HttpResponse(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } }),
    ),
  );
  return seen;
}

test('ListingsPage, with listings pending, opens on Pending with counts, the duplicate mark and the seller kind', async () => {
  const seen = setup();

  renderApp('/listings');

  expect(await screen.findAllByText('3 BHK flat in Sector 70')).not.toHaveLength(0);
  expect(screen.getAllByText('Possible duplicate').length).toBeGreaterThan(0);
  expect(screen.getAllByText('Owner').length).toBeGreaterThan(0);
  expect(screen.getByRole('button', { name: /^Pending/ })).toHaveTextContent('1');
  expect(seen).toEqual(['?status=pending_review']);
});

test('ListingsPage, with nothing pending, opens on Live and says so when empty', async () => {
  const seen = setup({ ...COUNTS, pending_review: 0 }, []);

  renderApp('/listings');

  expect(await screen.findByText('No live listings')).toBeInTheDocument();
  expect(seen).toEqual(['?status=live']);
});

test('ListingDetail, for a pending listing, shows the private photo and details and approves it', async () => {
  setup();
  const sent: unknown[] = [];
  server.use(
    http.get(`${BASE}/${ID}`, () => HttpResponse.json(detail())),
    http.post(`${BASE}/${ID}/decision`, async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json(detail({ status: 'live' }));
    }),
  );
  renderApp(`/listings/${ID}`);
  const user = userEvent.setup();

  expect(await screen.findByRole('img', { name: 'Photo 1' })).toBeInTheDocument();
  expect(screen.getByText('₹8,50,00,000 (negotiable)')).toBeInTheDocument();
  expect(screen.getByText(/Possible duplicate of/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Approve' }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));

  expect(sent).toEqual([{ action: 'approve' }]);
});

test('ListingDetail, rejecting, needs a reason and shows a 409 message', async () => {
  setup();
  const sent: unknown[] = [];
  server.use(
    http.get(`${BASE}/${ID}`, () => HttpResponse.json(detail())),
    http.post(`${BASE}/${ID}/decision`, async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json(
        { error: { code: 'CONFLICT', message: 'Already decided' } },
        { status: 409 },
      );
    }),
  );
  renderApp(`/listings/${ID}`);
  const user = userEvent.setup();

  await user.click(await screen.findByRole('button', { name: 'Reject' }));
  const dialog = screen.getByRole('dialog');
  await user.click(within(dialog).getByRole('button', { name: 'Reject' }));
  expect(sent).toEqual([]);
  await user.type(within(dialog).getByRole('textbox'), 'Blurry photos');
  await user.click(within(dialog).getByRole('button', { name: 'Reject' }));

  expect(await within(dialog).findByText(/Someone already decided/)).toBeInTheDocument();
  expect(sent).toEqual([{ action: 'reject', reason: 'Blurry photos' }]);
});

test('ListingFlagsPage, with an open flag, shows both listings and resolves it', async () => {
  setup();
  let resolved = false;
  server.use(
    http.get('/api/v1/listing/admin/flags', () =>
      HttpResponse.json(
        resolved
          ? []
          : [
              {
                id: 'f1',
                listingId: ID,
                kind: 'duplicate',
                matchedListingId: OTHER,
                createdAt: row.createdAt,
              },
            ],
      ),
    ),
    http.get(`${BASE}/${ID}`, () => HttpResponse.json(detail())),
    http.get(`${BASE}/${OTHER}`, () =>
      HttpResponse.json(detail({ id: OTHER, title: 'Same flat, other seller', status: 'live' })),
    ),
    http.post('/api/v1/listing/admin/flags/f1/resolve', () => {
      resolved = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderApp('/listings/flags');
  const user = userEvent.setup();

  expect(await screen.findByText('Same flat, other seller')).toBeInTheDocument();
  expect(screen.getByText('3 BHK flat in Sector 70')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Resolve' }));

  expect(await screen.findByText('No open flags')).toBeInTheDocument();
});
