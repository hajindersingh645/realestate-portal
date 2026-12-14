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
import {
  addDisputeEntry,
  decideDispute,
  getDisputeForStaff,
  listDisputesForStaff,
  raiseDispute,
  refundApprovedDisputes,
  takeDispute,
} from './disputes.service.js';

const BILLING = 'http://billing.test';
const net = setupServer(
  ...catalogHandlers,
  ...identityHandlers,
  http.get(`${CATALOG}/internal/lookups`, ({ request }) =>
    HttpResponse.json({ data: LOOKUPS.get(new URL(request.url).searchParams.get('group') ?? '') }),
  ),
  http.post(`${BILLING}/internal/charges`, () =>
    HttpResponse.json({ status: 'applied', source: 'quota' }),
  ),
  http.post(`${BILLING}/internal/charges/:key/refund`, ({ params }) => {
    if (billingDown) return new HttpResponse(null, { status: 503 });
    refunds.push(String(params.key));
    return HttpResponse.json({ status: 'refunded' });
  }),
);
const item = (code: string, meta: Record<string, boolean> | null = null, isActive = true) => ({
  code,
  label: code,
  isActive,
  meta,
});
const LOOKUPS = new Map([
  ['dispute_reason', [item('wrong_number'), item('retired', null, false)]],
  ['dispute_action', [item('called_buyer'), item('note')]],
  [
    'dispute_outcome',
    [
      item('wrong_number', { refund: true, markFake: true }),
      item('bought_before_unlock', { refund: true, markFake: false }),
      item('genuine', { refund: false, markFake: false }),
    ],
  ],
]);
let refunds: string[] = [];
let billingDown = false;
let orm: Orm;
const em = () => orm.em.fork();

beforeAll(async () => {
  net.listen();
  orm = await createLeadOrm(DB_URL, 'lead');
  await orm.migrator.up();
});
beforeEach(async () => {
  await truncateLead(em());
  refunds = [];
  billingDown = false;
});
afterAll(async () => {
  net.close();
  await orm.close();
});

async function posted(): Promise<string> {
  const actor = buyer();
  const deps = { catalogUrl: CATALOG, identityUrl: IDENTITY };
  const { id } = await createRequirement(em(), actor, deps, requirementInput());
  await submitMyRequirement(em(), actor, deps, id, { consent: true });
  await decideRequirement(em(), buyer(), id, 'approve', undefined, 'Asia/Kolkata');
  return id;
}

async function unlocked(id?: string) {
  id ??= await posted();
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

const staff = buyer();
const decide = (id: string, outcomeCode: string, note = 'Called twice, number is dead') =>
  decideDispute(em(), CATALOG, staff, id, { outcomeCode, note });
const disputeOf = async (unlockId: string) => {
  const [row] = await sql<{ id: string; status: string }>(
    em(),
    'select id, status from lead_disputes where unlock_id = ? order by created_at desc limit 1',
    [unlockId],
  );
  return row;
};
const unlockStatus = async (unlockId: string) =>
  (
    await sql<{ status: string }>(em(), 'select status from lead_unlocks where id = ?', [unlockId])
  )[0]?.status;
const decidedEvents = async () =>
  await sql(em(), "select 1 from outbox_events where routing_key = 'lead.dispute.decided'");
const refundJob = () => refundApprovedDisputes(em(), BILLING, () => undefined);

test('staff take a case and log steps; a decided case takes no more steps', async () => {
  const lead = await unlocked();
  const { id } = (await raise(lead), (await disputeOf(lead.unlockId)) ?? { id: '' });

  await takeDispute(em(), staff, id);
  await addDisputeEntry(em(), CATALOG, staff, id, {
    actionCode: 'called_buyer',
    note: 'No answer',
  });

  const view = await getDisputeForStaff(em(), id);
  expect(view.status).toBe('investigating');
  expect(view.entries.map((e) => [e.actionCode, e.note])).toEqual([['called_buyer', 'No answer']]);
  await expect(takeDispute(em(), staff, id)).rejects.toMatchObject({ httpStatus: 409 });
  await decide(id, 'genuine');
  await expect(
    addDisputeEntry(em(), CATALOG, staff, id, { actionCode: 'note', note: 'late' }),
  ).rejects.toMatchObject({ httpStatus: 409 });
});

test('a rejecting outcome shows the note to the professional and refunds nothing', async () => {
  const lead = await unlocked();
  await raise(lead);
  const id = (await disputeOf(lead.unlockId))?.id ?? '';

  await decide(id, 'genuine', 'Buyer confirmed on the phone');
  await refundJob();

  const view = await getLead(em(), lead.caller, lead.unlockId);
  expect(view.dispute).toMatchObject({
    status: 'rejected',
    decisionNote: 'Buyer confirmed on the phone',
  });
  expect(refunds).toEqual([]);
  expect(await decidedEvents()).toHaveLength(1);
});

test('deciding twice at once decides once', async () => {
  const lead = await unlocked();
  await raise(lead);
  const id = (await disputeOf(lead.unlockId))?.id ?? '';

  const results = await Promise.allSettled([
    decide(id, 'bought_before_unlock'),
    decide(id, 'genuine'),
  ]);

  expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(await decidedEvents()).toHaveLength(1);
});

test('the refund job, run twice and in parallel, refunds an approved lead once', async () => {
  const lead = await unlocked();
  await raise(lead);
  await decide((await disputeOf(lead.unlockId))?.id ?? '', 'bought_before_unlock');

  await Promise.all([refundJob(), refundJob()]);
  await refundJob();

  expect(refunds).toEqual([lead.unlockId]);
  expect(await unlockStatus(lead.unlockId)).toBe('refunded');
});

test('the refund job, while billing is down, keeps the lead active and refunds it later', async () => {
  const lead = await unlocked();
  await raise(lead);
  await decide((await disputeOf(lead.unlockId))?.id ?? '', 'bought_before_unlock');
  billingDown = true;

  await refundJob();
  expect(await unlockStatus(lead.unlockId)).toBe('active');

  billingDown = false;
  await refundJob();
  expect(await unlockStatus(lead.unlockId)).toBe('refunded');
});

test('a fake outcome marks the requirement fake and refunds every professional who unlocked it', async () => {
  const id = await posted();
  const [a, b, c] = [await unlocked(id), await unlocked(id), await unlocked(id)];
  await raise(a);
  await raise(b);

  await decide((await disputeOf(a.unlockId))?.id ?? '', 'wrong_number');
  await refundJob();

  expect(refunds.sort()).toEqual([a.unlockId, b.unlockId, c.unlockId].sort());
  expect((await disputeOf(b.unlockId))?.status).toBe('approved');
  expect((await disputeOf(c.unlockId))?.status).toBe('approved');
  const [req] = await sql<{ status: string }>(
    em(),
    'select status from requirements where id = ?',
    [id],
  );
  expect(req?.status).toBe('fake');
  expect(await decidedEvents()).toHaveLength(3);
  const view = await getDisputeForStaff(em(), (await disputeOf(a.unlockId))?.id ?? '');
  expect(view.buyerFakeCount).toBe(1);
});

test('listDisputesForStaff, by status, lists the open cases', async () => {
  const [a, b] = [await unlocked(), await unlocked()];
  await raise(a);
  await raise(b);
  await decide((await disputeOf(b.unlockId))?.id ?? '', 'genuine');

  const { data } = await listDisputesForStaff(em(), { status: 'open' });

  expect(data.map((d) => d.unlockId)).toEqual([a.unlockId]);
});
