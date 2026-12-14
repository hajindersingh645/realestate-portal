import { sql, type Orm } from '@hanu/service-kit';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createLeadOrm } from '../../orm.js';
import {
  buyer,
  CATALOG,
  catalogHandlers,
  DB_URL,
  IDENTITY,
  identityHandlers,
  requirementInput,
  truncateLead,
} from '../../test/testing.js';
import { unlockRequirement, type LeadCaller } from '../leads/leads.service.js';
import { decideRequirement } from '../moderation/moderation.service.js';
import { createRequirement, submitMyRequirement } from '../requirements/requirements.service.js';
import {
  addNote,
  getLead,
  leadsOfRequirement,
  recordStage,
  type StageInput,
} from './pipeline.service.js';

const BILLING = 'http://billing.test';
const net = setupServer(
  ...catalogHandlers,
  ...identityHandlers,
  http.get(`${CATALOG}/internal/lookups`, () =>
    HttpResponse.json({
      data: [
        { code: 'not_interested', isActive: true },
        { code: 'old_reason', isActive: false },
      ],
    }),
  ),
  http.post(`${BILLING}/internal/charges`, () =>
    HttpResponse.json({ status: 'applied', source: 'quota' }),
  ),
  http.get(`${IDENTITY}/internal/accounts`, ({ request }) =>
    HttpResponse.json({
      data: (new URL(request.url).searchParams.get('ids') ?? '')
        .split(',')
        .map((id) => ({ id, displayName: 'Gill Estates' })),
    }),
  ),
);
let orm: Orm;
const em = () => orm.em.fork();

beforeAll(async () => {
  net.listen();
  orm = await createLeadOrm(DB_URL, 'lead');
  await orm.migrator.up();
});
beforeEach(async () => {
  await truncateLead(em());
});
afterAll(async () => {
  net.close();
  await orm.close();
});

async function unlocked() {
  const actor = buyer();
  const deps = { catalogUrl: CATALOG, identityUrl: IDENTITY };
  const { id } = await createRequirement(em(), actor, deps, requirementInput());
  await submitMyRequirement(em(), actor, deps, id, { consent: true });
  await decideRequirement(em(), buyer(), id, 'approve', undefined, 'Asia/Kolkata');
  const caller: LeadCaller = {
    userId: randomUUID(),
    accountId: randomUUID(),
    accountStatus: 'approved',
  };
  const urls = { billingUrl: BILLING, identityUrl: IDENTITY };
  const lead = await unlockRequirement(em(), urls, caller, buyer(caller.userId), id);
  if (lead === 'processing') throw new Error('not unlocked');
  return { caller, unlockId: lead.unlockId, requirementId: id };
}

const record = (lead: { caller: LeadCaller; unlockId: string }, input: StageInput) =>
  recordStage(em(), CATALOG, 'lead-service', lead.caller, lead.unlockId, input);

test('a new lead is at stage new; stages move forward and may skip', async () => {
  const lead = await unlocked();
  expect((await getLead(em(), lead.caller, lead.unlockId)).stage).toBe('new');

  await record(lead, { stage: 'contacted', note: 'Called' });
  const view = await record(lead, { stage: 'site_visit' });

  expect(view.stage).toBe('site_visit');
  expect(view.events.map((e) => [e.stage, e.note, e.userId])).toEqual([
    ['contacted', 'Called', lead.caller.userId],
    ['site_visit', null, lead.caller.userId],
  ]);
});

test.each(['interested', 'contacted'] as const)(
  'from interested, recording %s again or backwards is refused',
  async (stage) => {
    const lead = await unlocked();
    await record(lead, { stage: 'interested' });

    await expect(record(lead, { stage })).rejects.toMatchObject({ httpStatus: 409 });
  },
);

test.each(['closed', 'lost'] as const)('%s is final', async (stage) => {
  const lead = await unlocked();
  await record(lead, {
    stage,
    ...(stage === 'lost' ? { lostReasonCode: 'not_interested' } : {}),
  });

  const after = stage === 'closed' ? { stage: 'lost' as const } : { stage: 'closed' as const };
  await expect(
    record(lead, {
      ...after,
      ...(after.stage === 'lost' ? { lostReasonCode: 'not_interested' } : {}),
    }),
  ).rejects.toMatchObject({ httpStatus: 409 });
});

test.each([
  ['lost', undefined],
  ['lost', 'old_reason'],
  ['lost', 'made_up'],
  ['contacted', 'not_interested'],
] as const)('stage %s with reason %s is refused', async (stage, lostReasonCode) => {
  const lead = await unlocked();

  await expect(
    record(lead, { stage, ...(lostReasonCode === undefined ? {} : { lostReasonCode }) }),
  ).rejects.toMatchObject({ httpStatus: 400 });
});

test('the same stage recorded twice at once is kept once', async () => {
  const lead = await unlocked();

  const results = await Promise.allSettled([
    record(lead, { stage: 'contacted' }),
    record(lead, { stage: 'contacted' }),
  ]);

  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect((await getLead(em(), lead.caller, lead.unlockId)).events).toHaveLength(1);
});

test('another account cannot read, move or annotate a lead', async () => {
  const lead = await unlocked();
  const other = { userId: randomUUID(), accountId: randomUUID(), accountStatus: 'approved' };

  await expect(getLead(em(), other, lead.unlockId)).rejects.toThrow(/not found/i);
  await expect(record({ ...lead, caller: other }, { stage: 'contacted' })).rejects.toThrow(
    /not found/i,
  );
  await expect(addNote(em(), other, lead.unlockId, 'x')).rejects.toThrow(/not found/i);
});

test('notes are listed for the account and never shown to staff', async () => {
  const lead = await unlocked();
  await record(lead, { stage: 'contacted' });

  const view = await addNote(em(), lead.caller, lead.unlockId, 'Prefers evenings');
  const staff = await leadsOfRequirement(em(), IDENTITY, lead.requirementId);

  expect(view.notes.map((n) => n.body)).toEqual(['Prefers evenings']);
  expect(staff.data).toHaveLength(1);
  expect(staff.data[0]).toMatchObject({ accountName: 'Gill Estates', stage: 'contacted' });
  expect(JSON.stringify(staff)).not.toContain('Prefers evenings');
});

test('the stage history cannot be edited by the service', async () => {
  const lead = await unlocked();
  await record(lead, { stage: 'contacted' });

  await expect(
    sql(
      orm.em.fork(),
      "select has_table_privilege('svc_lead_app', 'lead.lead_stage_events', 'UPDATE,DELETE') as yes",
    ),
  ).resolves.toEqual([{ yes: false }]);
});

test('recording a stage queues lead.stage.reached once per stage', async () => {
  const lead = await unlocked();

  await record(lead, { stage: 'contacted' });
  await expect(record(lead, { stage: 'contacted' })).rejects.toMatchObject({ httpStatus: 409 });

  const events = await sql<{ payload: unknown }>(
    em(),
    `select envelope->'payload' as payload from outbox_events
      where routing_key = 'lead.stage.reached'`,
  );
  expect(events.map((e) => e.payload)).toEqual([
    { unlockId: lead.unlockId, accountId: lead.caller.accountId, stage: 'contacted' },
  ]);
});
