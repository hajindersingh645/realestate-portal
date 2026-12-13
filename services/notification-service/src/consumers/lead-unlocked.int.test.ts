import type { EventEnvelope, LeadUnlockedPayload } from '@hanu/contracts';
import { sql, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createNotificationOrm } from '../orm.js';
import type { SmsProvider } from '../providers/sms-provider.js';
import { handleLeadUnlocked } from './lead-unlocked.js';

const DB_URL =
  process.env.TEST_NOTIFICATION_DATABASE_URL ??
  'postgresql://svc_notification:svc_notification@localhost:5433/real_estate_test';
const PHONE = '+919815020002';

let orm: Orm;
let sent: { to: string; body: string }[];
let buyerId: string;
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
  buyerId = randomUUID();
  await sql(orm.em.fork(), 'truncate notifications, recipients');
  await sql(
    orm.em.fork(),
    `insert into recipients (user_id, name, phone, updated_at) values (?, 'Asha', ?, now())`,
    [buyerId, PHONE],
  );
});

afterAll(async () => {
  await orm.close();
});

test('handleLeadUnlocked, delivered twice, texts the buyer once with the professional’s name', async () => {
  const envelope: EventEnvelope<LeadUnlockedPayload> = {
    eventId: randomUUID(),
    timestamp: new Date().toISOString(),
    producer: 'lead-service',
    payload: {
      requirementId: randomUUID(),
      buyerUserId: buyerId,
      accountId: randomUUID(),
      professionalName: 'Gill Estates',
    },
  };
  const handle = () =>
    orm.em.fork().transactional((em) => handleLeadUnlocked(em, sms, 'en-IN', envelope));

  await handle();
  await handle();

  expect(sent).toEqual([
    {
      to: PHONE,
      body: 'Hanu.property: Gill Estates unlocked your requirement and may contact you. See who in your dashboard.',
      dltTemplateId: null,
    },
  ]);
});
