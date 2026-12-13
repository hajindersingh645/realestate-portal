import { sql, type Actor, type Em } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';

/** Test-only helpers shared by the billing-service integration tests. */
export const DB_URL =
  process.env.TEST_BILLING_DATABASE_URL ??
  'postgresql://svc_billing:svc_billing@localhost:5433/real_estate_test';
export const APP_DB_URL =
  process.env.TEST_BILLING_APP_DATABASE_URL ??
  'postgresql://svc_billing_app:svc_billing_app@localhost:5433/real_estate_test';

export function staff(): Actor {
  return { service: 'billing-service', userId: randomUUID(), ip: '127.0.0.1' };
}

export async function truncateCatalogue(em: Em): Promise<void> {
  await sql(
    em,
    'truncate plans, plan_prices, point_packs, subscriptions, payment_mandates, outbox_events cascade',
  );
}
