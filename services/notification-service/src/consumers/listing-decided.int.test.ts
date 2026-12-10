import type { EventEnvelope, ListingDecisionPayload } from '@hanu/contracts';
import { sql, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createNotificationOrm } from '../orm.js';
import type { SmsProvider } from '../providers/sms-provider.js';
import { handleListingDecided } from './listing-decided.js';

const DB_URL =
  process.env.TEST_NOTIFICATION_DATABASE_URL ??
  'postgresql://svc_notification:svc_notification@localhost:5433/real_estate_test';
const PHONE = '+919815020002';

let orm: Orm;
let sent: { to: string; body: string }[];
let sellerId: string;
const sms: SmsProvider = {
  send: (message) => {
    sent.push(message);
    return Promise.resolve({ providerMessageId: `p-${String(sent.length)}` });
  },
};

beforeAll(async () => {
  orm = await createNotificationOrm(DB_URL, 'notification');
  await orm.migrator.up();
});

beforeEach(async () => {
  sent = [];
  sellerId = randomUUID();
  await sql(orm.em.fork(), 'truncate notifications, recipients');
  await sql(
    orm.em.fork(),
    `insert into recipients (user_id, name, phone, updated_at) values (?, 'Asha', ?, now())`,
    [sellerId, PHONE],
  );
});

afterAll(async () => {
  await orm.close();
});

function event(
  status: ListingDecisionPayload['status'],
  reason: string | null = null,
): EventEnvelope<ListingDecisionPayload> {
  return {
    eventId: randomUUID(),
    timestamp: new Date().toISOString(),
    producer: 'listing-service',
    payload: { listingId: randomUUID(), sellerUserId: sellerId, status, reason },
  };
}

async function handle(envelope: EventEnvelope<ListingDecisionPayload>): Promise<void> {
  await orm.em.fork().transactional((em) => handleListingDecided(em, sms, 'en-IN', envelope));
}

test.each([
  ['live', null, 'is approved and live. Buyers can now see it and send enquiries.'],
  [
    'rejected',
    'Blurry photos',
    'was not approved. Reason: Blurry photos. Edit it and resubmit from your dashboard.',
  ],
] as const)(
  'handleListingDecided, for %s, texts the seller with that template',
  async (status, reason, text) => {
    await handle(event(status, reason));

    expect(sent).toEqual([
      { to: PHONE, body: `Hanu.property: your listing ${text}`, dltTemplateId: null },
    ]);
    const rows = await sql(orm.em.fork(), 'select user_id, template_code from notifications');
    expect(rows).toEqual([{ user_id: sellerId, template_code: `listing.${status}` }]);
  },
);

test('handleListingDecided, for the same event delivered twice, sends once', async () => {
  const twice = event('live');

  await handle(twice);
  await handle(twice);

  expect(sent).toHaveLength(1);
});

test('handleListingDecided, for a seller not copied here yet, throws so the broker retries', async () => {
  await sql(orm.em.fork(), 'truncate recipients');

  await expect(handle(event('live'))).rejects.toThrow(/recipient/);

  expect(sent).toHaveLength(0);
});
