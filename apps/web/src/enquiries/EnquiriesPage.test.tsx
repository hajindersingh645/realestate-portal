import { screen } from '@testing-library/react';
import { http, HttpResponse, server } from '@hanu/web-kit/testing';
import { expect, test } from 'vitest';
import { LISTING_ID, signedIn } from '../test/fixtures';
import { renderApp } from '../test/render';

const enquiry = {
  id: 'e1',
  listingId: LISTING_ID,
  listingTitle: '3 BHK flat in Sector 70',
  message: 'Is it available?',
  buyerName: 'Asha',
  buyerPhone: '+919815012345',
  createdAt: '2026-11-05T10:00:00.000000Z',
};

function sellerSignedIn(): void {
  signedIn(['listing.manage_own'], 'owner');
  server.use(
    http.get('/api/v1/accounts/me', () =>
      HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 }),
    ),
  );
}

test('EnquiriesPage, with an enquiry, shows the buyer name, a call link and the listing', async () => {
  sellerSignedIn();
  server.use(
    http.get('/api/v1/listing/enquiries/mine', () =>
      HttpResponse.json({ data: [enquiry], nextCursor: null, contactsUnavailable: false }),
    ),
  );

  renderApp('/enquiries');

  expect((await screen.findAllByText('Asha')).length).toBeGreaterThan(0);
  expect(screen.getAllByRole('link', { name: '+919815012345' })[0]).toHaveAttribute(
    'href',
    'tel:+919815012345',
  );
  expect(screen.getAllByText('Is it available?').length).toBeGreaterThan(0);
});

test('EnquiriesPage, when identity is down, says names could not be loaded', async () => {
  sellerSignedIn();
  server.use(
    http.get('/api/v1/listing/enquiries/mine', () =>
      HttpResponse.json({
        data: [{ ...enquiry, buyerName: null, buyerPhone: null }],
        nextCursor: null,
        contactsUnavailable: true,
      }),
    ),
  );

  renderApp('/enquiries');

  expect(await screen.findByText(/could not be loaded just now/)).toBeInTheDocument();
});
