import { sql, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createBillingOrm } from '../../orm.js';
import { DB_URL, staff } from '../../test/testing.js';
import { saveSetting } from '../settings/index.js';
import { grantPoints, refundCharge } from '../wallet/index.js';
import { creditStageReward } from './rewards.service.js';

let orm: Orm;
const em = () => orm.em.fork();
const TZ = 'Asia/Kolkata';

const resetSettings = () =>
  sql(
    em(),
    `delete from settings where key in ('points.stageRewards', 'points.rewardMonthlyCap')
       and version > 1`,
  );

beforeAll(async () => {
  orm = await createBillingOrm(DB_URL, 'billing');
  await orm.migrator.up();
});
beforeEach(async () => {
  await sql(em(), 'truncate point_lots, point_ledger, charges cascade');
  await resetSettings();
  await saveSetting(em(), staff(), 'points.stageRewards', { contacted: 5, site_visit: 10 });
  await saveSetting(em(), staff(), 'points.rewardMonthlyCap', 12);
});
afterAll(async () => {
  await resetSettings();
  await orm.close();
});

const reward = (accountId: string, unlockId: string, stage: string) =>
  creditStageReward(em(), TZ, { unlockId, accountId, stage });
const lots = async (accountId: string) =>
  await sql<{ total: number; left: number; key: string }>(
    em(),
    `select points_total as total, points_remaining as "left", reward_key as key
       from point_lots where account_id = ? order by created_at, id`,
    [accountId],
  );

test('a stage reward, delivered twice, credits one lot with a ledger row', async () => {
  const account = randomUUID();
  const unlock = randomUUID();

  await reward(account, unlock, 'contacted');
  await reward(account, unlock, 'contacted');

  expect(await lots(account)).toEqual([{ total: 5, left: 5, key: `${unlock}:contacted` }]);
  const ledger = await sql(em(), "select 1 from point_ledger where reason = 'reward'");
  expect(ledger).toHaveLength(1);
});

test('a stage without a reward, or rewards switched off, credits nothing', async () => {
  const account = randomUUID();
  await reward(account, randomUUID(), 'interested');
  await saveSetting(em(), staff(), 'points.stageRewards', {});

  await reward(account, randomUUID(), 'contacted');

  expect(await lots(account)).toEqual([]);
});

test('rewards in parallel stop at the monthly cap', async () => {
  const account = randomUUID();

  await Promise.all([1, 2, 3].map(() => reward(account, randomUUID(), 'contacted')));

  expect((await lots(account)).map((l) => l.total)).toEqual([5, 5]);
});

test('a reward for a lead already refunded is not paid', async () => {
  const account = randomUUID();
  const unlock = randomUUID();
  await refundCharge(em(), unlock);

  await reward(account, unlock, 'contacted');

  expect(await lots(account)).toEqual([]);
});

test('refunding the lead takes back what is left of its rewards, not other points', async () => {
  const account = randomUUID();
  const unlock = randomUUID();
  await saveSetting(em(), staff(), 'points.rewardMonthlyCap', 100);
  await grantPoints(em(), staff(), account, { id: randomUUID(), points: 50, reason: 'gift' });
  await reward(account, unlock, 'contacted');
  await reward(account, unlock, 'site_visit');
  await sql(em(), `update point_lots set points_remaining = 2 where reward_key = ?`, [
    `${unlock}:site_visit`,
  ]);

  await refundCharge(em(), unlock);
  await refundCharge(em(), unlock);

  expect((await lots(account)).map((l) => [l.key, l.left])).toEqual([
    [null, 50],
    [`${unlock}:contacted`, 0],
    [`${unlock}:site_visit`, 0],
  ]);
  const reversed = await sql<{ delta: number }>(
    em(),
    "select delta from point_ledger where reason = 'reward_reversed' order by delta",
  );
  expect(reversed.map((r) => r.delta)).toEqual([-5, -2]);
});

test('a rewards setting worth an unlock or more, or an unlock price at or below it, is refused', async () => {
  await expect(
    saveSetting(em(), staff(), 'points.stageRewards', { contacted: 300, closed: 200 }),
  ).rejects.toMatchObject({ httpStatus: 409 });
  await expect(saveSetting(em(), staff(), 'points.unlockCost', 15)).rejects.toMatchObject({
    httpStatus: 409,
  });
});

test('a reward racing the refund of its lead never outlives the refund', async () => {
  const account = randomUUID();
  await saveSetting(em(), staff(), 'points.rewardMonthlyCap', 100_000);
  const unlocks = Array.from({ length: 40 }, () => randomUUID());
  for (const unlock of unlocks) {
    await sql(
      em(),
      `insert into charges (id, idempotency_key, account_id, action, source, points, status)
       values (?, ?, ?, 'lead.unlock', 'points', 10, 'applied')`,
      [randomUUID(), unlock, account],
    );
  }

  await Promise.all(
    unlocks.flatMap((unlock) => [reward(account, unlock, 'contacted'), refundCharge(em(), unlock)]),
  );

  const kept = await sql<{ n: number }>(
    em(),
    `select count(*)::int n from point_lots where account_id = ? and reward_key is not null and points_remaining > 0`,
    [account],
  );
  expect(kept[0]?.n).toBe(0);
});
