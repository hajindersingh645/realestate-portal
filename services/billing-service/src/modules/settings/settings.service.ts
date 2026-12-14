import { EXCHANGES } from '@hanu/contracts';
import {
  audit,
  ConflictError,
  getSetting,
  sql,
  uuidv7,
  type Actor,
  type Em,
} from '@hanu/service-kit';
import { SETTING_VALUES } from './settings.schemas.js';

export interface Setting {
  key: string;
  value: unknown;
}

export async function listSettings(em: Em): Promise<Setting[]> {
  const data: Setting[] = [];
  for (const key of SETTING_VALUES.keys()) {
    data.push({ key, value: await getSetting(em, key) });
  }
  return data;
}

/** A change is the next version. Two at once: the primary key refuses the second. */
export async function saveSetting(
  em: Em,
  actor: Actor,
  key: string,
  value: unknown,
): Promise<Setting> {
  return await em.transactional(async (tx) => {
    await guardRewards(tx, key, value);
    const before = await getSetting(tx, key);
    await sql(
      tx,
      `insert into settings (key, version, value, changed_by)
       select ?, max(version) + 1, ?::jsonb, ? from settings where key = ?`,
      [key, JSON.stringify(value), actor.userId, key],
    );
    await audit(tx, EXCHANGES.billing, actor, {
      action: 'setting.changed',
      targetType: 'setting',
      targetId: uuidv7(),
      diff: { before: { key, value: before }, after: { key, value } },
    });
    return { key, value };
  });
}

const total = (rewards: Record<string, number>): number =>
  Object.values(rewards).reduce((sum, points) => sum + points, 0);

/**
 * Rewards for one lead must stay below the price of unlocking it, or clicking through the stages
 * would make leads free (§7.5). Checked on either side of the comparison, under a lock on both.
 */
async function guardRewards(tx: Em, key: string, value: unknown): Promise<void> {
  if (key !== 'points.stageRewards' && key !== 'points.unlockCost') return;
  await sql(tx, `select pg_advisory_xact_lock(hashtext('billing.rewards'))`);
  const rewards =
    key === 'points.stageRewards'
      ? (value as Record<string, number>)
      : await getSetting<Record<string, number>>(tx, 'points.stageRewards');
  const cost =
    key === 'points.unlockCost'
      ? (value as number)
      : await getSetting<number>(tx, 'points.unlockCost');
  if (total(rewards) >= cost) {
    throw new ConflictError(
      `Stage rewards (${String(total(rewards))} points) must stay below the unlock price (${String(cost)})`,
    );
  }
}
