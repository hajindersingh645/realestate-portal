import { useSession } from '@hanu/web-kit';
import { fakeToken, http, HttpResponse, server, TEST_USER } from '@hanu/web-kit/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { renderApp } from '../test/render';

const admin = () => {
  useSession
    .getState()
    .signIn({ accessToken: fakeToken(['admin.billing.manage']), user: TEST_USER });
};

test('a new pack is sent in paise', async () => {
  admin();
  let sent: unknown;
  server.use(
    http.get('/api/v1/billing/admin/plans', () => HttpResponse.json({ data: [] })),
    http.get('/api/v1/billing/admin/point-packs', () => HttpResponse.json({ data: [] })),
    http.post('/api/v1/billing/admin/point-packs', async ({ request }) => {
      sent = await request.json();
      return HttpResponse.json({}, { status: 201 });
    }),
  );
  const user = userEvent.setup();
  renderApp('/billing/plans');

  await user.click(await screen.findByRole('button', { name: 'New pack' }));
  await user.type(screen.getByLabelText('Points'), '5000');
  await user.type(screen.getByLabelText('Price (₹, GST included)'), '2500');
  await user.click(screen.getByRole('button', { name: 'Save' }));

  expect(await screen.findByText('Pack added')).toBeInTheDocument();
  expect(sent).toEqual({ points: 5000, price: '250000' });
});

test('saving the posting fee sends paise', async () => {
  admin();
  let sent: unknown;
  server.use(
    http.get('/api/v1/billing/admin/settings', () =>
      HttpResponse.json({ data: [{ key: 'requirement.fee', value: '50000' }] }),
    ),
    http.put('/api/v1/billing/admin/settings/requirement.fee', async ({ request }) => {
      sent = await request.json();
      return HttpResponse.json({ key: 'requirement.fee', value: '60000' });
    }),
  );
  const user = userEvent.setup();
  renderApp('/billing/settings');

  const fee = await screen.findByLabelText('Requirement posting fee (₹)');
  expect(fee).toHaveValue('500');
  await user.clear(fee);
  await user.type(fee, '600');
  await user.click(screen.getByRole('button', { name: /Save Requirement/ }));

  expect(await screen.findByText('Setting saved')).toBeInTheDocument();
  expect(sent).toEqual({ value: '60000' });
});

test('orders and invoices list what staff need to trace a payment', async () => {
  admin();
  server.use(
    http.get('/api/v1/billing/admin/orders', () =>
      HttpResponse.json({
        data: [
          {
            id: 'o1',
            createdAt: '2026-12-13T07:00:00.000Z',
            status: 'paid',
            item: '5000 points',
            buyerName: 'Gill Estates',
            total: '250000',
            currency: 'INR',
          },
        ],
        nextCursor: null,
      }),
    ),
  );
  renderApp('/billing/orders');

  const list = await screen.findByRole('list', { name: 'Orders' });

  expect(await within(list).findByText(/Gill Estates · 5000 points · ₹2,500/)).toBeInTheDocument();
});
