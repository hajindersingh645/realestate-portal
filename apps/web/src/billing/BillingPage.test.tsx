import { http, HttpResponse, server } from '@hanu/web-kit/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test } from 'vitest';
import { signedIn } from '../test/fixtures';
import { renderApp } from '../test/render';

afterEach(() => {
  delete window.Razorpay;
});

function billing(available = false) {
  signedIn(['billing.purchase', 'lead.unlock'], 'professional');
  server.use(
    http.get('/api/v1/billing/wallet', () =>
      HttpResponse.json({ balance: 700, subscription: null, ledger: [] }),
    ),
    http.get('/api/v1/billing/plans', () =>
      HttpResponse.json({
        data: [
          {
            id: 'p1',
            name: 'Basic',
            limits: { leadUnlocks: 5, activeListings: 5 },
            prices: [{ id: 'price-1', interval: 'monthly', amount: '99900' }],
          },
        ],
      }),
    ),
    http.get('/api/v1/billing/point-packs', () => HttpResponse.json({ data: [] })),
    http.get('/api/v1/billing/invoices', () => HttpResponse.json({ data: [], nextCursor: null })),
    http.get('/api/v1/billing/mandate', () =>
      HttpResponse.json({ available, active: false, method: null }),
    ),
  );
}

test('buying a plan orders with an idempotency key, pays and has the server verify it', async () => {
  billing();
  const seen: { key: string | null; body: unknown; proof?: unknown } = { key: null, body: null };
  server.use(
    http.post('/api/v1/billing/orders', async ({ request }) => {
      seen.key = request.headers.get('idempotency-key');
      seen.body = await request.json();
      return HttpResponse.json(
        { orderId: 'o1', gatewayOrderId: 'order_1', keyId: 'k', amount: '99900', currency: 'INR' },
        { status: 201 },
      );
    }),
    http.post('/api/v1/billing/orders/o1/verify', async ({ request }) => {
      seen.proof = await request.json();
      return HttpResponse.json({ status: 'paid' });
    }),
  );
  window.Razorpay = class {
    constructor(private readonly options: { handler: (proof: object) => void }) {}
    open() {
      this.options.handler({ razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' });
    }
  } as unknown as NonNullable<Window['Razorpay']>;
  const user = userEvent.setup();
  renderApp('/billing');

  await user.click(await screen.findByRole('button', { name: 'Buy Basic' }));
  expect(screen.queryByLabelText('Renew automatically')).not.toBeInTheDocument();
  await user.type(screen.getByLabelText('Name on invoice'), 'Asha');
  await user.type(screen.getByLabelText('Billing address'), 'SCO 1, Mohali');
  await user.type(screen.getByLabelText('State code'), '03');
  await user.click(screen.getByRole('button', { name: 'Continue to payment' }));

  expect(await screen.findByText(/Payment received/)).toBeInTheDocument();
  expect(seen.key).toMatch(/^[A-Za-z0-9_-]{8,}$/);
  expect(seen.body).toEqual({
    type: 'subscription',
    planPriceId: 'price-1',
    billingDetails: { name: 'Asha', address: 'SCO 1, Mohali', stateCode: '03' },
  });
  expect(seen.proof).toEqual({ razorpayPaymentId: 'pay_1', razorpaySignature: 'sig' });
});

test('with auto mode on, checkout offers automatic renewal', async () => {
  billing(true);
  const user = userEvent.setup();
  renderApp('/billing');

  await user.click(await screen.findByRole('button', { name: 'Buy Basic' }));
  await user.click(await screen.findByLabelText('Renew automatically'));

  expect(screen.getByLabelText('Mobile number')).toBeInTheDocument();
});
