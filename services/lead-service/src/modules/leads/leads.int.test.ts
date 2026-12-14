import { ForbiddenError, NotFoundError, sql, type Orm } from '@hanu/service-kit';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { createLeadOrm } from '../../orm.js';
import {
  buyer,
  CATALOG,
  catalogHandlers,
  CITY,
  DB_URL,
  FLAT,
  IDENTITY,
  identityHandlers,
  requirementInput,
  truncateLead,
} from '../../test/testing.js';
import { decideRequirement } from '../moderation/moderation.service.js';
import { createRequirement, submitMyRequirement } from '../requirements/requirements.service.js';
import {
  countPublicRequirements,
  getPublicRequirement,
  listMyLeads,
  listPublicRequirements,
  listUnlocksForBuyer,
  sweepPendingUnlocks,
  unlockRequirement,
  type LeadCaller,
} from './leads.service.js';

const deps = { catalogUrl: CATALOG, identityUrl: IDENTITY };
const BILLING = 'http://billing.test';
const urls = { billingUrl: BILLING, identityUrl: IDENTITY };

/** billing-service, intercepted: what it answers, and what it was asked. */
let billing: 'applied' | 'declined' | 'down' = 'applied';
let charges: { idempotencyKey: string; accountId: string; action: string }[] = [];
let refunds: string[] = [];
const billingHandlers = [
  http.post(`${BILLING}/internal/charges`, async ({ request }) => {
    charges.push((await request.json()) as (typeof charges)[number]);
    if (billing === 'down') return new HttpResponse(null, { status: 503 });
    return HttpResponse.json(
      billing === 'applied'
        ? { status: 'applied', source: 'quota' }
        : { status: 'declined', reason: 'insufficient_points' },
    );
  }),
  http.post(`${BILLING}/internal/charges/:key/refund`, ({ params }) => {
    if (billing === 'down') return new HttpResponse(null, { status: 503 });
    refunds.push(String(params.key));
    return HttpResponse.json({ status: 'refunded' });
  }),
];
const net = setupServer(...catalogHandlers, ...identityHandlers, ...billingHandlers);
let orm: Orm;

beforeAll(async () => {
  net.listen();
  orm = await createLeadOrm(DB_URL, 'lead');
  await orm.migrator.up();
});

beforeEach(async () => {
  await truncateLead(orm.em.fork());
  billing = 'applied';
  charges = [];
  refunds = [];
});

afterEach(() => {
  net.resetHandlers();
});

afterAll(async () => {
  net.close();
  await orm.close();
});

async function live(buyerId = randomUUID()): Promise<string> {
  const actor = buyer(buyerId);
  const { id } = await createRequirement(orm.em.fork(), actor, deps, requirementInput());
  await submitMyRequirement(orm.em.fork(), actor, deps, id, { consent: true });
  await decideRequirement(orm.em.fork(), buyer(), id, 'approve', undefined, 'Asia/Kolkata');
  return id;
}

const pro = (accountId = randomUUID(), accountStatus = 'approved'): LeadCaller => ({
  userId: randomUUID(),
  accountId,
  accountStatus,
});
const unlock = (caller: LeadCaller, id: string) =>
  unlockRequirement(orm.em.fork(), urls, caller, buyer(caller.userId), id);
const lead = async (caller: LeadCaller, id: string) => {
  const result = await unlock(caller, id);
  if (result === 'processing') throw new Error('still processing');
  return result;
};
const sweep = () => sweepPendingUnlocks(orm.em.fork(), urls, 'lead-service');
const age = (minutes: number) =>
  sql(orm.em.fork(), 'update lead_unlocks set unlocked_at = now() - make_interval(mins => ?)', [
    minutes,
  ]);
const state = async () => {
  const unlocks = await sql<{ status: string }>(
    orm.em.fork(),
    'select status from lead_unlocks order by id',
  );
  const [r] = await sql<{ c: number }>(orm.em.fork(), 'select unlock_count as c from requirements');
  return { unlocks: unlocks.map((u) => u.status), count: r?.c };
};

test('unlock, when 6 accounts click at once, lets 5 in and answers the 6th with LEAD_FULL', async () => {
  const id = await live();

  const results = await Promise.allSettled(Array.from({ length: 6 }, () => unlock(pro(), id)));

  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5);
  const [failed] = results.filter((r) => r.status === 'rejected');
  expect(failed?.status === 'rejected' && failed.reason).toMatchObject({ code: 'LEAD_FULL' });
  const [row] = await sql<{ n: number; c: number }>(
    orm.em.fork(),
    'select (select count(*)::int from lead_unlocks) as n, unlock_count as c from requirements',
  );
  expect(row).toEqual({ n: 5, c: 5 });
});

test('unlock, on a double click by one account, keeps one unlock and counts it once', async () => {
  const id = await live();
  const caller = pro();

  const [a, b] = [await lead(caller, id), await lead(caller, id)];

  expect(a.unlockId).toBe(b.unlockId);
  expect(a.buyer).toEqual({ name: 'Asha', phone: '+919815012345' });
  const [row] = await sql<{ c: number }>(
    orm.em.fork(),
    'select unlock_count as c from requirements',
  );
  expect(row?.c).toBe(1);
  const audits = await sql(
    orm.em.fork(),
    "select 1 from outbox_events where envelope::text like '%lead.unlocked%'",
  );
  expect(audits).toHaveLength(1);
});

test('unlock, on two simultaneous clicks by one account, answers both with the same unlock', async () => {
  const id = await live();
  const caller = pro();

  const [a, b] = await Promise.all([lead(caller, id), lead(caller, id)]);

  expect(a.unlockId).toBe(b.unlockId);
  const [row] = await sql<{ c: number }>(
    orm.em.fork(),
    'select unlock_count as c from requirements',
  );
  expect(row?.c).toBe(1);
});

test('unlock, for a pending account or a caller without one, returns 403', async () => {
  const id = await live();

  await expect(unlock(pro(randomUUID(), 'pending'), id)).rejects.toBeInstanceOf(ForbiddenError);
  await expect(unlock({ userId: randomUUID() }, id)).rejects.toBeInstanceOf(ForbiddenError);
});

test('unlock and public view, for an expired or hidden requirement, return 404', async () => {
  const expired = await live();
  const hidden = await live();
  await sql(
    orm.em.fork(),
    "update requirements set expires_at = now() - interval '1 minute' where id = ?",
    [expired],
  );
  await decideRequirement(orm.em.fork(), buyer(), hidden, 'hide', 'Spam', 'Asia/Kolkata');

  for (const id of [expired, hidden]) {
    await expect(unlock(pro(), id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getPublicRequirement(orm.em.fork(), id)).rejects.toBeInstanceOf(NotFoundError);
  }
  expect((await listPublicRequirements(orm.em.fork(), {})).data).toEqual([]);
});

test('unlock charges billing with the unlock id and tells the buyer once', async () => {
  const id = await live();
  const caller = pro();

  const first = await lead(caller, id);
  await lead(caller, id);

  expect(charges).toEqual([
    {
      idempotencyKey: first.unlockId,
      accountId: caller.accountId,
      action: 'lead.unlock',
      referenceId: id,
    },
  ]);
  const events = await sql(
    orm.em.fork(),
    "select 1 from outbox_events where routing_key = 'lead.unlocked'",
  );
  expect(events).toHaveLength(1);
});

test('a declined unlock answers 402, frees the slot and may be tried again', async () => {
  const id = await live();
  const caller = pro();
  billing = 'declined';

  await expect(unlock(caller, id)).rejects.toMatchObject({
    code: 'INSUFFICIENT_POINTS',
    httpStatus: 402,
  });
  expect(await state()).toEqual({ unlocks: ['failed'], count: 0 });

  billing = 'applied';
  await lead(caller, id);
  expect(await state()).toEqual({ unlocks: ['failed', 'active'], count: 1 });
});

test('when billing does not answer, the unlock waits without a contact until the sweep', async () => {
  const id = await live();
  const caller = pro();
  billing = 'down';

  expect(await unlock(caller, id)).toBe('processing');
  expect((await listMyLeads(orm.em.fork(), caller, undefined)).data).toEqual([]);
  expect(await state()).toEqual({ unlocks: ['pending'], count: 1 });

  billing = 'applied';
  await age(2);
  await sweep();

  expect(await state()).toEqual({ unlocks: ['active'], count: 1 });
  expect(new Set(charges.map((c) => c.idempotencyKey)).size).toBe(1);
  expect((await listMyLeads(orm.em.fork(), caller, undefined)).data).toHaveLength(1);
});

test('a sweep leaves an unlock younger than a minute to its own request', async () => {
  const id = await live();
  billing = 'down';
  await unlock(pro(), id);
  billing = 'applied';

  await sweep();

  expect(await state()).toEqual({ unlocks: ['pending'], count: 1 });
});

test('after 15 minutes the sweep refunds and frees the slot, but not while billing is down', async () => {
  const id = await live();
  billing = 'down';
  await unlock(pro(), id);
  await age(16);

  await sweep();
  expect(await state()).toEqual({ unlocks: ['pending'], count: 1 });

  net.use(
    http.post(`${BILLING}/internal/charges`, () => new HttpResponse(null, { status: 503 })),
    http.post(`${BILLING}/internal/charges/:key/refund`, ({ params }) => {
      refunds.push(String(params.key));
      return HttpResponse.json({ status: 'refunded' });
    }),
  );
  await sweep();

  expect(await state()).toEqual({ unlocks: ['failed'], count: 0 });
  expect(refunds).toHaveLength(1);
});

test('a pending unlock of a requirement that stopped being live is refunded, not charged', async () => {
  const id = await live();
  billing = 'down';
  await unlock(pro(), id);
  billing = 'applied';
  charges = [];
  await sql(orm.em.fork(), "update requirements set status = 'hidden'");
  await age(2);

  await sweep();

  expect(charges).toEqual([]);
  expect(refunds).toHaveLength(1);
  expect(await state()).toEqual({ unlocks: ['failed'], count: 0 });
});

test('my leads, for the unlocking account only, shows the buyer contact', async () => {
  const id = await live();
  const mine = pro();
  await unlock(mine, id);

  const own = await listMyLeads(orm.em.fork(), mine, undefined);
  const other = await listMyLeads(orm.em.fork(), pro(), undefined);

  expect(own.data.map((l) => [l.id, l.buyer.phone])).toEqual([[id, '+919815012345']]);
  expect(other.data).toEqual([]);
});

test('public list, for a buyer whose name carries a phone number, shows "Buyer" and filters by city', async () => {
  net.use(
    http.get(`${IDENTITY}/internal/users/:id`, ({ params }) =>
      HttpResponse.json({
        id: params.id,
        name: 'Asha 9815012345',
        phone: '+919815012345',
        registeredAs: 'buyer',
        status: 'active',
      }),
    ),
  );
  const id = await live();

  const page = await listPublicRequirements(orm.em.fork(), { cityId: CITY });
  const none = await listPublicRequirements(orm.em.fork(), { cityId: randomUUID() });

  expect(page.data.map((r) => [r.id, r.buyerName])).toEqual([[id, 'Buyer']]);
  expect(none.data).toEqual([]);
});

test('countPublicRequirements, with the list filters and propertyTypeIds, counts only matching live requirements', async () => {
  await live();
  const count = (f: Parameters<typeof countPublicRequirements>[1]) =>
    countPublicRequirements(orm.em.fork(), f);

  const byTypes = await listPublicRequirements(orm.em.fork(), { propertyTypeIds: FLAT });

  expect(await count({ cityId: CITY })).toEqual({ count: 1, more: false });
  expect(await count({ cityId: randomUUID() })).toEqual({ count: 0, more: false });
  expect(await count({ propertyTypeIds: `${randomUUID()},${FLAT}` })).toEqual({
    count: 1,
    more: false,
  });
  expect(await count({ propertyTypeIds: randomUUID() })).toEqual({ count: 0, more: false });
  expect(byTypes.data).toHaveLength(1);
});

test('unlocked by, for the owner, lists accounts with names, and without them when identity is down', async () => {
  const buyerId = randomUUID();
  const id = await live(buyerId);
  const account = randomUUID();
  await lead(pro(account), id);
  net.use(
    http.get(`${IDENTITY}/internal/accounts`, () =>
      HttpResponse.json({
        data: [
          {
            id: account,
            slug: 'sharma',
            displayName: 'Sharma Realty',
            type: 'agency',
            licenseNumber: null,
          },
        ],
      }),
    ),
  );

  const named = await listUnlocksForBuyer(orm.em.fork(), buyerId, id, IDENTITY);
  net.use(http.get(`${IDENTITY}/internal/accounts`, () => HttpResponse.error()));
  const bare = await listUnlocksForBuyer(orm.em.fork(), buyerId, id, IDENTITY);

  expect(named).toMatchObject({
    namesUnavailable: false,
    data: [{ accountId: account, displayName: 'Sharma Realty' }],
  });
  expect(bare).toMatchObject({
    namesUnavailable: true,
    data: [{ accountId: account, displayName: null }],
  });
  await expect(
    listUnlocksForBuyer(orm.em.fork(), randomUUID(), id, IDENTITY),
  ).rejects.toBeInstanceOf(NotFoundError);
});

test('a charge applied after the unlock was released by a parallel request is refunded', async () => {
  const id = await live();
  net.use(
    http.post(`${BILLING}/internal/charges`, async () => {
      await sql(orm.em.fork(), "update lead_unlocks set status = 'failed'");
      return HttpResponse.json({ status: 'applied', source: 'quota' });
    }),
  );

  await expect(unlock(pro(), id)).rejects.toMatchObject({ code: 'UNLOCK_CANCELLED' });

  expect(refunds).toHaveLength(1);
});
