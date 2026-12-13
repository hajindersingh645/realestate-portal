import { EXCHANGES } from '@hanu/contracts';
import { audit, getSetting, sql, uuidv7, type Actor, type Em } from '@hanu/service-kit';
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
