import { sql, uuidv7, type Em } from '@hanu/service-kit';

/** Launch values (plan D2). Staff change them in the panel; this never overwrites a row. */
export async function runSeed(em: Em): Promise<{ plans: number; prices: number; packs: number }> {
  const plans = await sql<{ id: string }>(
    em,
    `insert into plans (id, code, version, name, account_types, limits)
     select ?, 'basic', 1, 'Basic', '{agent,consultant,agency}',
            '{"leadUnlocks": 5, "activeListings": 5}'
      where not exists (select 1 from plans where code = 'basic')
     returning id`,
    [uuidv7()],
  );
  const prices =
    plans[0] === undefined
      ? []
      : await sql(
          em,
          `insert into plan_prices (id, plan_id, "interval", amount)
           values (?, ?, 'monthly', 99900) returning id`,
          [uuidv7(), plans[0].id],
        );
  const packs = await sql(
    em,
    `insert into point_packs (id, points, price)
     select ?, 5000, 250000 where not exists (select 1 from point_packs) returning id`,
    [uuidv7()],
  );
  return { plans: plans.length, prices: prices.length, packs: packs.length };
}
