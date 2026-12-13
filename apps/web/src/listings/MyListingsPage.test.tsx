import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse, server } from '@hanu/web-kit/testing';
import { expect, test } from 'vitest';
import { FLAT, LISTING_ID, listing, MOHALI, SECTOR_70, signedIn } from '../test/fixtures';
import { renderApp } from '../test/render';

const OWNER = ['listing.create', 'listing.manage_own'];
const base = `/api/v1/listing/listings/mine/${LISTING_ID}`;

function ownerSignedIn(): void {
  signedIn(OWNER, 'owner');
  server.use(
    http.get('/api/v1/accounts/me', () =>
      HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 }),
    ),
    http.get(`${base}/media`, () => HttpResponse.json([])),
  );
}

test('the home page, for an owner, lands on My listings with status badges and the Enquiries link', async () => {
  ownerSignedIn();
  server.use(
    http.get('/api/v1/listing/listings/mine', () =>
      HttpResponse.json({
        data: [listing({ status: 'live' }), listing({ id: 'l2', status: 'rejected' })],
        nextCursor: null,
      }),
    ),
  );

  renderApp('/');

  expect(await screen.findByRole('heading', { name: 'My listings' })).toBeInTheDocument();
  expect(await screen.findByText('Live')).toBeInTheDocument();
  expect(screen.getByText('Not approved')).toBeInTheDocument();
  expect(screen.getAllByRole('link', { name: 'Enquiries' }).length).toBeGreaterThan(0);
});

test('MyListingsPage, when the list fails, offers to retry', async () => {
  ownerSignedIn();
  server.use(
    http.get('/api/v1/listing/listings/mine', () =>
      HttpResponse.json({ error: { code: 'X', message: 'x' } }, { status: 500 }),
    ),
  );

  renderApp('/listings');

  expect(await screen.findByRole('button', { name: /retry|try again/i })).toBeInTheDocument();
});

test('ListingEditPage, filled in for a flat, sends price in minor units with the flat details and opens the listing', async () => {
  ownerSignedIn();
  let sent: Record<string, unknown> = {};
  server.use(
    http.post('/api/v1/listing/listings', async ({ request }) => {
      sent = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(listing(), { status: 201 });
    }),
    http.get(base, () => HttpResponse.json(listing())),
  );
  renderApp('/listings/new');
  const user = userEvent.setup();

  await user.selectOptions(await screen.findByLabelText('Property type'), FLAT);
  await user.type(screen.getByLabelText('Title'), '3 BHK flat in Sector 70');
  await user.type(
    screen.getByLabelText('Description'),
    'Sunny corner flat on the 4th floor, near the market.',
  );
  await user.type(screen.getByLabelText('Price (INR)'), '8500000');
  await user.selectOptions(screen.getByLabelText('City'), MOHALI);
  await user.selectOptions(screen.getByLabelText('Locality'), SECTOR_70);
  await user.type(screen.getByLabelText('Size'), '1650');
  await user.selectOptions(screen.getByLabelText('Unit'), 'sqft');
  await user.type(screen.getByLabelText('Floor'), '4');
  await user.click(screen.getByLabelText('Lift', { selector: '[name="attr.lift"]' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));

  expect(await screen.findByRole('button', { name: 'Send for review' })).toBeInTheDocument();
  expect(sent).toMatchObject({
    purpose: 'sale',
    propertyTypeId: FLAT,
    price: '850000000',
    cityId: MOHALI,
    localityId: SECTOR_70,
    areaValue: '1650',
    attributes: { floor: 4, lift: true },
  });
});

test('ListingEditPage, when the server refuses a field, shows the error under it', async () => {
  ownerSignedIn();
  server.use(
    http.get(base, () => HttpResponse.json(listing())),
    http.put(base, () =>
      HttpResponse.json(
        { error: { code: 'VALIDATION', message: 'body/description Remove the phone number' } },
        { status: 400 },
      ),
    ),
  );
  renderApp(`/listings/${LISTING_ID}/edit`);
  const user = userEvent.setup();

  await user.click(await screen.findByRole('button', { name: 'Save' }));

  expect(await screen.findByText('Remove the phone number')).toBeInTheDocument();
});

test('ListingDetailPage, for a draft, uploads a photo and sends it for review', async () => {
  ownerSignedIn();
  let status = 'draft';
  const uploads: string[] = [];
  server.use(
    http.get(base, () => HttpResponse.json(listing({ status: status as 'draft' }))),
    http.post(`${base}/media`, ({ request }) => {
      uploads.push(request.headers.get('content-type') ?? '');
      return HttpResponse.json(
        { id: 'm1', kind: 'photo', contentType: 'image/png', sort: 0 },
        { status: 201 },
      );
    }),
    http.post(`${base}/submit`, () => {
      status = 'pending_review';
      return HttpResponse.json(listing({ status: 'pending_review' }));
    }),
  );
  renderApp(`/listings/${LISTING_ID}`);
  const user = userEvent.setup();

  await user.upload(
    await screen.findByLabelText(/Choose images/),
    new File([new Uint8Array([0x89, 0x50])], 'flat.png', { type: 'image/png' }),
  );
  await user.click(screen.getByRole('button', { name: 'Send for review' }));

  expect(await screen.findByText('Waiting for review')).toBeInTheDocument();
  expect(uploads).toEqual(['image/png']);
});

test('ListingDetailPage, for an expired listing, refreshes it; a refusal shows the reason', async () => {
  ownerSignedIn();
  server.use(
    http.get(base, () => HttpResponse.json(listing({ status: 'expired' }))),
    http.post(`${base}/refresh`, () =>
      HttpResponse.json(
        { error: { code: 'ACTIVATIONS_UNAVAILABLE', message: 'Plans open soon' } },
        { status: 409 },
      ),
    ),
  );
  renderApp(`/listings/${LISTING_ID}`);
  const user = userEvent.setup();

  await user.click(await screen.findByRole('button', { name: 'Refresh listing' }));

  expect(await screen.findByText(/Plans open soon/)).toBeInTheDocument();
});

test('sending for review without a plan says so and links to Billing', async () => {
  ownerSignedIn();
  server.use(
    http.get(base, () => HttpResponse.json(listing())),
    http.get(`${base}/media`, () => HttpResponse.json([])),
    http.post(`${base}/submit`, () =>
      HttpResponse.json({ error: { code: 'NO_SUBSCRIPTION', message: 'x' } }, { status: 402 }),
    ),
  );
  renderApp(`/listings/${LISTING_ID}`);

  await userEvent.click(await screen.findByRole('button', { name: 'Send for review' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('You need an active plan');
  expect(screen.getByRole('link', { name: 'Go to Billing' })).toHaveAttribute('href', '/billing');
});
