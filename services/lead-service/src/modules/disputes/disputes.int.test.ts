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
import { getLead } from '../pipeline/pipeline.service.js';
import { createRequirement, submitMyRequirement } from '../requirements/requirements.service.js';
import { raiseDispute } from './disputes.service.js';

const BILLING = 'http://billing.test';
const net = setupServer(
  ...catalogHandlers,
  ...identityHandlers,
  http.get(`${CATALOG}/internal/lookups`, () =>
    HttpResponse.json({
      data: [
        { code: 'wrong_number', isActive: true },
        { code: 'retired', isActive: false },
      ],
    }),
  ),
  http.post(`${BILLING}/internal/charges`, () =>
    HttpResponse.json({ status: 'applied', source: 'quota' }),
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
  return { caller, unlockId: lead.unlockId };
}

const raise = (lead: { caller: LeadCaller; unlockId: string }, reasonCode = 'wrong_number') =>
  raiseDispute(em(), CATALOG, lead.caller, lead.unlockId, {
    reasonCode,
    detail: 'Number 98150 12345 is switched off',
  });
const disputes = async () =>
  (await sql<{ n: number }>(em(), 'select count(*)::int n from lead_disputes'))[0]?.n;

test('raiseDispute, on an active lead within the window, opens one and shows it on the lead', async () => {
  const lead = await unlocked();

  const view = await raise(lead);

  expect(view.dispute).toMatchObject({
    status: 'open',
    reasonCode: 'wrong_number',
    detail: 'Number 98150 12345 is switched off',
    decisionNote: null,
  });
  expect((await getLead(em(), lead.caller, lead.unlockId)).dispute?.status).toBe('open');
});

test('raiseDispute, twice at once, opens one and refuses the other with 409', async () => {
  const lead = await unlocked();

  const results = await Promise.allSettled([raise(lead), raise(lead)]);

  expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(await disputes()).toBe(1);
});

test('raiseDispute, after the dispute window, answers DISPUTE_WINDOW_CLOSED', async () => {
  const lead = await unlocked();
  await sql(em(), "update lead_unlocks set unlocked_at = now() - interval '8 days'");

  await expect(raise(lead)).rejects.toMatchObject({
    code: 'DISPUTE_WINDOW_CLOSED',
    httpStatus: 409,
  });
  expect(await disputes()).toBe(0);
});

test('raiseDispute, after a decided dispute on the same lead, is refused', async () => {
  const lead = await unlocked();
  await raise(lead);
  await sql(
    em(),
    `update lead_disputes set status = 'rejected', outcome_code = 'genuine', decided_at = now()`,
  );

  await expect(raise(lead)).rejects.toMatchObject({ httpStatus: 409 });
});

test('raiseDispute, on a refunded lead or by another account, answers 404 or 409', async () => {
  const lead = await unlocked();
  const other = { ...lead, caller: { ...lead.caller, accountId: randomUUID() } };
  await expect(raise(other)).rejects.toMatchObject({ httpStatus: 404 });

  await sql(em(), "update lead_unlocks set status = 'refunded'");

  await expect(raise(lead)).rejects.toMatchObject({ httpStatus: 404 });
  expect(await disputes()).toBe(0);
});

test('raiseDispute, with a retired or unknown reason, answers 400', async () => {
  const lead = await unlocked();

  await expect(raise(lead, 'retired')).rejects.toMatchObject({ httpStatus: 400 });
  await expect(raise(lead, 'made_up')).rejects.toMatchObject({ httpStatus: 400 });
});
