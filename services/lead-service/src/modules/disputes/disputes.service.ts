import {
  AppError,
  ConflictError,
  ForbiddenError,
  getSetting,
  internalGet,
  NotFoundError,
  sql,
  uuidv7,
  ValidationError,
  type Em,
} from '@hanu/service-kit';
import { getLead, type LeadTimeline } from '../pipeline/index.js';

export interface DisputeInput {
  reasonCode: string;
  detail?: string;
}

interface Caller {
  userId: string;
  accountId?: string;
}

class DisputeWindowClosedError extends AppError {
  constructor(days: number) {
    super('DISPUTE_WINDOW_CLOSED', `A lead can be disputed within ${String(days)} days`, 409);
  }
}

/** A code from one of staff's lookup groups, still active. */
export async function checkLookup(
  catalogUrl: string,
  group: string,
  code: string,
  field: string,
): Promise<void> {
  const { data } = await internalGet<{ data: { code: string; isActive: boolean }[] }>(
    catalogUrl,
    `/internal/lookups?group=${group}`,
  );
  if (!data.some((item) => item.code === code && item.isActive)) {
    throw new ValidationError(`body/${field} Choose one of the listed options`);
  }
}

/**
 * The professional says a lead was bad (§7.6). Once per lead, only while it is active and within
 * `dispute.windowDays` of the unlock: all three are the `where` of one insert. The detail is
 * private to staff, so it may quote the buyer's number.
 */
export async function raiseDispute(
  em: Em,
  catalogUrl: string,
  caller: Caller,
  unlockId: string,
  input: DisputeInput,
): Promise<LeadTimeline> {
  const accountId = caller.accountId;
  if (accountId === undefined) throw new ForbiddenError('Only a professional account has leads');
  await checkLookup(catalogUrl, 'dispute_reason', input.reasonCode, 'reasonCode');
  return await em.transactional(async (tx) => {
    const days = await getSetting<number>(tx, 'dispute.windowDays');
    const [raised] = await sql(
      tx,
      `insert into lead_disputes (id, unlock_id, raised_by_user_id, reason_code, detail, status, created_at)
       select ?, u.id, ?, ?, ?, 'open', now() from lead_unlocks u
        where u.id = ? and u.account_id = ? and u.status = 'active'
          and u.unlocked_at > now() - make_interval(days => ?)
          and not exists (select 1 from lead_disputes d where d.unlock_id = u.id)
       on conflict do nothing returning id`,
      [
        uuidv7(),
        caller.userId,
        input.reasonCode,
        input.detail?.trim() ?? null,
        unlockId,
        accountId,
        days,
      ],
    );
    if (raised === undefined) await whyNot(tx, accountId, unlockId, days);
    return await getLead(tx, caller, unlockId);
  });
}

async function whyNot(tx: Em, accountId: string, unlockId: string, days: number): Promise<never> {
  const [unlock] = await sql<{ late: boolean }>(
    tx,
    `select u.unlocked_at <= now() - make_interval(days => ?) as late from lead_unlocks u
      where u.id = ? and u.account_id = ? and u.status = 'active'`,
    [days, unlockId, accountId],
  );
  if (unlock === undefined) throw new NotFoundError('Lead not found');
  if (unlock.late) throw new DisputeWindowClosedError(days);
  throw new ConflictError('This lead has already been disputed');
}
