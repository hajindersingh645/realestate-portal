import { getSetting, sql, uuidv7, type Em } from '@hanu/service-kit';

export interface StageReached {
  unlockId: string;
  accountId: string;
  stage: string;
}

/**
 * Pays the reward for a lead stage (§7.5), once: the lot's `reward_key` is unique. Nothing is paid
 * when the stage has no reward, past `points.rewardMonthlyCap` in the platform's calendar month,
 * or for a lead whose charge was refunded. The account lock makes parallel rewards queue for the cap.
 */
export async function creditStageReward(
  em: Em,
  timeZone: string,
  event: StageReached,
): Promise<void> {
  await em.transactional(async (tx) => {
    const rewards = new Map(
      Object.entries(await getSetting<Record<string, number>>(tx, 'points.stageRewards')),
    );
    const points = rewards.get(event.stage) ?? 0;
    if (points <= 0) return;
    await sql(tx, 'select pg_advisory_xact_lock(hashtext(?::text))', [event.accountId]);
    // A refund of this lead locks its charge for update: this waits for it to commit, and a
    // refund that starts later waits for this reward, so its reversal sees the new lot.
    await sql(tx, 'select 1 from charges where idempotency_key = ? for share', [event.unlockId]);
    const cap = await getSetting<number>(tx, 'points.rewardMonthlyCap');
    const months = await getSetting<number>(tx, 'points.validityMonths');
    const lot = uuidv7();
    const [paid] = await sql(
      tx,
      `insert into point_lots (id, account_id, points_total, points_remaining, expires_at, reward_key)
       select ?, ?, ?, ?, now() + make_interval(months => ?), ?
        where not exists (select 1 from charges where idempotency_key = ? and status = 'refunded')
          and (select coalesce(sum(points_total), 0) from point_lots
                where account_id = ? and reward_key is not null
                  and created_at >= date_trunc('month', now() at time zone ?) at time zone ?) + ? <= ?
       on conflict do nothing returning id`,
      [
        lot,
        event.accountId,
        points,
        points,
        months,
        `${event.unlockId}:${event.stage}`,
        event.unlockId,
        event.accountId,
        timeZone,
        timeZone,
        points,
        cap,
      ],
    );
    if (paid === undefined) return;
    await sql(
      tx,
      `insert into point_ledger (id, account_id, lot_id, delta, reason)
       values (?, ?, ?, ?, 'reward')`,
      [uuidv7(), event.accountId, lot, points],
    );
  });
}
