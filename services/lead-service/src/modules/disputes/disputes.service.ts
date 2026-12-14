import {
  EXCHANGES,
  ROUTING_KEYS,
  type LeadDisputeDecidedPayload,
  type RequirementStatus,
} from '@hanu/contracts';
import {
  AppError,
  audit,
  ConflictError,
  decodeCursor,
  encodeCursor,
  ForbiddenError,
  getSetting,
  internalGet,
  internalPost,
  NotFoundError,
  outboxAdd,
  sql,
  uuidv7,
  ValidationError,
  type Actor,
  type Em,
} from '@hanu/service-kit';
import { getLead, type LeadTimeline } from '../pipeline/index.js';
import { recordTransition } from '../requirements/index.js';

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

// ---- Staff: investigate, decide, refund (§7.6) ----

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
const at = (column: string) => `to_char(${column} at time zone 'UTC', ${ISO})`;
const PAGE = 50;
const OPEN = `status in ('open', 'investigating')`;

interface Outcome {
  refund: boolean;
  markFake: boolean;
}

export interface StaffDisputeRow {
  id: string;
  unlockId: string;
  requirementId: string;
  accountId: string;
  reasonCode: string;
  status: string;
  parentDisputeId: string | null;
  createdAt: string;
}

export interface StaffDisputeView extends StaffDisputeRow {
  raisedByUserId: string | null;
  detail: string | null;
  outcomeCode: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  unlockStatus: string;
  unlockedAt: string;
  /** Requirements of this buyer found fake so far: staff decide whether to suspend them. */
  buyerFakeCount: number;
  entries: { actorUserId: string; actionCode: string; note: string | null; createdAt: string }[];
  stages: { stage: string; note: string | null; createdAt: string }[];
}

const ROW = `d.id, d.unlock_id as "unlockId", u.requirement_id as "requirementId",
  u.account_id as "accountId", d.reason_code as "reasonCode", d.status,
  d.parent_dispute_id as "parentDisputeId", ${at('d.created_at')} as "createdAt"`;

export async function listDisputesForStaff(
  em: Em,
  filter: { status?: string; cursor?: string },
): Promise<{ data: StaffDisputeRow[]; nextCursor: string | null }> {
  const [cursorAt, lastId] =
    filter.cursor === undefined ? [null, null] : decodeCursor(filter.cursor);
  const rows = await sql<StaffDisputeRow>(
    em,
    `select ${ROW} from lead_disputes d join lead_unlocks u on u.id = d.unlock_id
      where (?::text is null or d.status = ?)
        and (?::timestamptz is null or (d.created_at, d.id) < (?::timestamptz, ?::uuid))
      order by d.created_at desc, d.id desc limit ?`,
    [filter.status ?? null, filter.status ?? null, cursorAt, cursorAt, lastId, PAGE + 1],
  );
  const page = rows.slice(0, PAGE);
  const last = page.at(-1);
  return {
    data: page,
    nextCursor:
      rows.length > PAGE && last !== undefined ? encodeCursor(last.createdAt, last.id) : null,
  };
}

export async function getDisputeForStaff(em: Em, id: string): Promise<StaffDisputeView> {
  const [row] = await sql<StaffDisputeView>(
    em,
    `select ${ROW}, d.raised_by_user_id as "raisedByUserId", d.detail,
            d.outcome_code as "outcomeCode", d.decided_by as "decidedBy",
            ${at('d.decided_at')} as "decidedAt", d.decision_note as "decisionNote",
            u.status as "unlockStatus", ${at('u.unlocked_at')} as "unlockedAt",
            (select count(*)::int from requirements f
              where f.buyer_id = r.buyer_id and f.status = 'fake') as "buyerFakeCount",
            coalesce((select json_agg(json_build_object('actorUserId', e.actor_user_id,
                  'actionCode', e.action_code, 'note', e.note, 'createdAt', ${at('e.created_at')})
                order by e.created_at, e.id)
              from lead_dispute_entries e where e.dispute_id = d.id), '[]') as entries,
            coalesce((select json_agg(json_build_object('stage', s.stage, 'note', s.note,
                  'createdAt', ${at('s.created_at')}) order by s.created_at, s.id)
              from lead_stage_events s where s.unlock_id = u.id), '[]') as stages
       from lead_disputes d
       join lead_unlocks u on u.id = d.unlock_id
       join requirements r on r.id = u.requirement_id
      where d.id = ?`,
    [id],
  );
  if (row === undefined) throw new NotFoundError('Dispute not found');
  return row;
}

async function openOr409(em: Em, id: string): Promise<never> {
  const current = await getDisputeForStaff(em, id);
  throw new ConflictError(`This dispute is already ${current.status}`);
}

/** A staff member starts working the case. */
export async function takeDispute(em: Em, actor: Actor, id: string): Promise<StaffDisputeView> {
  const [taken] = await sql(
    em,
    `update lead_disputes set status = 'investigating' where id = ? and status = 'open' returning id`,
    [id],
  );
  if (taken === undefined) await openOr409(em, id);
  await audit(em, EXCHANGES.lead, actor, {
    action: 'dispute.taken',
    targetType: 'lead_dispute',
    targetId: id,
  });
  return await getDisputeForStaff(em, id);
}

/** One step of the investigation, appended to the case file while the case is open. */
export async function addDisputeEntry(
  em: Em,
  catalogUrl: string,
  actor: Actor,
  id: string,
  input: { actionCode: string; note?: string },
): Promise<StaffDisputeView> {
  await checkLookup(catalogUrl, 'dispute_action', input.actionCode, 'actionCode');
  const [added] = await sql(
    em,
    `insert into lead_dispute_entries (id, dispute_id, actor_user_id, action_code, note, created_at)
     select ?, d.id, ?, ?, ?, now() from lead_disputes d where d.id = ? and d.${OPEN}
     returning id`,
    [uuidv7(), actor.userId, input.actionCode, input.note?.trim() ?? null, id],
  );
  if (added === undefined) await openOr409(em, id);
  return await getDisputeForStaff(em, id);
}

async function outcomeOf(catalogUrl: string, code: string): Promise<Outcome> {
  const { data } = await internalGet<{
    data: { code: string; isActive: boolean; meta: Record<string, unknown> | null }[];
  }>(catalogUrl, '/internal/lookups?group=dispute_outcome');
  const found = data.find((item) => item.code === code && item.isActive);
  if (found === undefined) throw new ValidationError('body/outcomeCode Choose an outcome');
  return { refund: found.meta?.refund === true, markFake: found.meta?.markFake === true };
}

interface Decided {
  id: string;
  unlockId: string;
  requirementId: string;
  accountId: string;
  userId: string;
}

const DECIDED = `d.id, d.unlock_id as "unlockId", u.requirement_id as "requirementId",
  u.account_id as "accountId", u.user_id as "userId"`;

/**
 * Approve or reject, by the outcome's flags. A fake outcome also marks the requirement fake and
 * approves a dispute for every other active unlock of it, linked to this case. Refunds follow
 * from `refundApprovedDisputes`, so nothing here waits on billing.
 */
export async function decideDispute(
  em: Em,
  catalogUrl: string,
  actor: Actor,
  id: string,
  input: { outcomeCode: string; note: string },
): Promise<StaffDisputeView> {
  const note = input.note.trim();
  if (note.length < 3) throw new ValidationError('body/note Write the decision note');
  const outcome = await outcomeOf(catalogUrl, input.outcomeCode);
  const status = outcome.refund ? 'approved' : 'rejected';
  await em.transactional(async (tx) => {
    const decide = `set status = ?, outcome_code = ?, decided_by = ?, decided_at = now(),
                        decision_note = ?`;
    const values = [status, input.outcomeCode, actor.userId, note];
    const [decided] = await sql<Decided>(
      tx,
      `update lead_disputes d ${decide} from lead_unlocks u
        where d.id = ? and d.${OPEN} and u.id = d.unlock_id returning ${DECIDED}`,
      [...values, id],
    );
    const first = decided ?? (await openOr409(tx, id));
    const all: Decided[] = [first];
    if (outcome.refund && outcome.markFake) all.push(...(await markFake(tx, actor, first, values)));
    for (const one of all) await tell(tx, actor, one, status, note);
    await audit(tx, EXCHANGES.lead, actor, {
      action: 'dispute.decided',
      targetType: 'lead_dispute',
      targetId: id,
      diff: { after: { status, outcomeCode: input.outcomeCode, note, linked: all.length - 1 } },
    });
  });
  return await getDisputeForStaff(em, id);
}

async function markFake(
  tx: Em,
  actor: Actor,
  first: Decided,
  values: unknown[],
): Promise<Decided[]> {
  const [moved] = await sql<{ from: RequirementStatus }>(
    tx,
    `update requirements r set status = 'fake', updated_at = now()
       from (select id, status from requirements where id = ? for update) old
      where r.id = old.id and old.status <> 'fake' returning old.status as from`,
    [first.requirementId],
  );
  if (moved !== undefined) {
    await recordTransition(tx, actor, first.requirementId, moved.from, 'fake', 'dispute');
  }
  const others = `select u.id from lead_unlocks u where u.requirement_id = ? and u.status = 'active'
                   and u.id <> ?`;
  // Open disputes on the same requirement are decided with this case...
  const closed = await sql<Decided>(
    tx,
    `update lead_disputes d set status = ?, outcome_code = ?, decided_by = ?, decided_at = now(),
            decision_note = ? from lead_unlocks u
      where d.${OPEN} and d.unlock_id in (${others}) and u.id = d.unlock_id
      returning ${DECIDED}`,
    [...values, first.requirementId, first.unlockId],
  );
  // ...and every other active unlock without one gets its own approved case, linked to this one.
  const opened = await sql<Decided>(
    tx,
    `with added as (
       insert into lead_disputes (id, unlock_id, parent_dispute_id, reason_code, status,
                                  outcome_code, decided_by, decided_at, decision_note, created_at)
       select gen_random_uuid(), u.id, ?, p.reason_code, ?, ?, ?, now(), ?, now()
         from lead_unlocks u, lead_disputes p
        where p.id = ? and u.id in (${others})
          and not exists (select 1 from lead_disputes x where x.unlock_id = u.id
                           and x.status in ('open', 'investigating', 'approved'))
       returning id, unlock_id)
     select a.id, a.unlock_id as "unlockId", u.requirement_id as "requirementId",
            u.account_id as "accountId", u.user_id as "userId"
       from added a join lead_unlocks u on u.id = a.unlock_id`,
    [first.id, ...values, first.id, first.requirementId, first.unlockId],
  );
  return [...closed, ...opened];
}

async function tell(
  tx: Em,
  actor: Actor,
  d: Decided,
  status: 'approved' | 'rejected',
  decisionNote: string,
): Promise<void> {
  const payload: LeadDisputeDecidedPayload = {
    disputeId: d.id,
    unlockId: d.unlockId,
    requirementId: d.requirementId,
    accountId: d.accountId,
    userId: d.userId,
    status,
    decisionNote,
  };
  await outboxAdd(tx, {
    exchange: EXCHANGES.lead,
    routingKey: ROUTING_KEYS.leadDisputeDecided,
    producer: actor.service,
    payload,
  });
}

/**
 * Every minute: refunds approved disputes whose lead is still active. The unlock row stays locked
 * while billing refunds (key = unlock id, so a repeat refunds nothing more); a failure leaves it
 * active for the next run.
 */
export async function refundApprovedDisputes(
  em: Em,
  billingUrl: string,
  onError: (error: unknown) => void,
): Promise<void> {
  const due = await sql<{ unlockId: string }>(
    em,
    `select d.unlock_id as "unlockId" from lead_disputes d
       join lead_unlocks u on u.id = d.unlock_id
      where d.status = 'approved' and u.status = 'active'
      order by d.decided_at limit 100`,
  );
  for (const { unlockId } of due) {
    try {
      await em.transactional(async (tx) => {
        const [active] = await sql(
          tx,
          `select 1 from lead_unlocks where id = ? and status = 'active' for update`,
          [unlockId],
        );
        if (active === undefined) return;
        await internalPost(billingUrl, `/internal/charges/${unlockId}/refund`, {});
        await sql(tx, `update lead_unlocks set status = 'refunded' where id = ?`, [unlockId]);
      });
    } catch (error) {
      onError(error);
    }
  }
}
