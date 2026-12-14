import { EXCHANGES, ROUTING_KEYS, type LeadStageReachedPayload } from '@hanu/contracts';
import {
  ConflictError,
  ForbiddenError,
  internalGet,
  NotFoundError,
  outboxAdd,
  sql,
  uuidv7,
  ValidationError,
  type Em,
} from '@hanu/service-kit';

/** In order: a lead only moves to a later one. `closed` and `lost` are final. */
export const STAGES = [
  'new',
  'contacted',
  'interested',
  'site_visit',
  'negotiation',
  'closed',
  'lost',
] as const;
export type Stage = (typeof STAGES)[number];

export interface StageInput {
  stage: Exclude<Stage, 'new'>;
  lostReasonCode?: string;
  note?: string;
}

export interface StageEvent {
  stage: string;
  lostReasonCode: string | null;
  note: string | null;
  userId: string;
  createdAt: string;
}

export interface LeadDisputeView {
  status: string;
  reasonCode: string;
  detail: string | null;
  decisionNote: string | null;
  createdAt: string;
}

export interface LeadTimeline {
  unlockId: string;
  stage: string;
  /** The latest dispute on this lead, if any. */
  dispute: LeadDisputeView | null;
  events: StageEvent[];
  notes: { id: string; userId: string; body: string; createdAt: string }[];
}

interface Caller {
  userId: string;
  accountId?: string;
}

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
const EVENTS = `coalesce((select json_agg(json_build_object(
       'stage', e.stage, 'lostReasonCode', e.lost_reason_code, 'note', e.note, 'userId', e.user_id,
       'createdAt', to_char(e.created_at at time zone 'UTC', ${ISO}))
     order by e.created_at, e.id)
   from lead_stage_events e where e.unlock_id = u.id), '[]') as events`;
/** The account's own paid unlock. */
const MINE = `u.id = ? and u.account_id = ? and u.status = 'active'`;

function accountOf(caller: Caller): string {
  if (caller.accountId === undefined) {
    throw new ForbiddenError('Only a professional account has leads');
  }
  return caller.accountId;
}

export async function getLead(em: Em, caller: Caller, unlockId: string): Promise<LeadTimeline> {
  const [row] = await sql<LeadTimeline>(
    em,
    `select u.id as "unlockId", u.pipeline_stage as stage, ${EVENTS},
            coalesce((select json_agg(json_build_object(
                  'id', n.id, 'userId', n.user_id, 'body', n.body,
                  'createdAt', to_char(n.created_at at time zone 'UTC', ${ISO}))
                order by n.created_at, n.id)
              from lead_notes n where n.unlock_id = u.id), '[]') as notes,
            (select json_build_object('status', d.status, 'reasonCode', d.reason_code,
                  'detail', d.detail, 'decisionNote', d.decision_note,
                  'createdAt', to_char(d.created_at at time zone 'UTC', ${ISO}))
               from lead_disputes d where d.unlock_id = u.id
              order by d.created_at desc, d.id desc limit 1) as dispute
       from lead_unlocks u where ${MINE}`,
    [unlockId, accountOf(caller)],
  );
  if (row === undefined) throw new NotFoundError('Lead not found');
  return row;
}

/** A lost lead says why, with one of the reasons staff keep in master data. */
async function checkReason(catalogUrl: string, input: StageInput): Promise<void> {
  const code = input.lostReasonCode;
  if (input.stage !== 'lost') {
    if (code !== undefined)
      throw new ValidationError('body/lostReasonCode is only for a lost lead');
    return;
  }
  const { data } = await internalGet<{ data: { code: string; isActive: boolean }[] }>(
    catalogUrl,
    '/internal/lookups?group=lost_reason',
  );
  if (!data.some((reason) => reason.code === code && reason.isActive)) {
    throw new ValidationError('body/lostReasonCode Choose why the lead was lost');
  }
}

export async function recordStage(
  em: Em,
  catalogUrl: string,
  producer: string,
  caller: Caller,
  unlockId: string,
  input: StageInput,
): Promise<LeadTimeline> {
  const accountId = accountOf(caller);
  await checkReason(catalogUrl, input);
  const order = `{${STAGES.join(',')}}`;
  return await em.transactional(async (tx) => {
    // Forward only, and nothing after a final stage: both are conditions of the one update.
    const [moved] = await sql(
      tx,
      `update lead_unlocks u set pipeline_stage = ?
        where ${MINE} and u.pipeline_stage not in ('closed', 'lost')
          and array_position(?::text[], u.pipeline_stage) < array_position(?::text[], ?)
        returning u.id`,
      [input.stage, unlockId, accountId, order, order, input.stage],
    );
    if (moved === undefined) {
      const lead = await getLead(tx, caller, unlockId);
      throw new ConflictError(`A lead at ${lead.stage} cannot move to ${input.stage}`);
    }
    await sql(
      tx,
      `insert into lead_stage_events (id, unlock_id, stage, lost_reason_code, note, user_id, created_at)
       values (?, ?, ?, ?, ?, ?, now())`,
      [
        uuidv7(),
        unlockId,
        input.stage,
        input.lostReasonCode ?? null,
        input.note?.trim() ?? null,
        caller.userId,
      ],
    );
    const payload: LeadStageReachedPayload = { unlockId, accountId, stage: input.stage };
    await outboxAdd(tx, {
      exchange: EXCHANGES.lead,
      routingKey: ROUTING_KEYS.leadStageReached,
      producer,
      payload,
    });
    return await getLead(tx, caller, unlockId);
  });
}

export async function addNote(
  em: Em,
  caller: Caller,
  unlockId: string,
  body: string,
): Promise<LeadTimeline> {
  const [added] = await sql(
    em,
    `insert into lead_notes (id, unlock_id, user_id, body, created_at)
     select ?, u.id, ?, ?, now() from lead_unlocks u where ${MINE} returning id`,
    [uuidv7(), caller.userId, body.trim(), unlockId, accountOf(caller)],
  );
  if (added === undefined) throw new NotFoundError('Lead not found');
  return await getLead(em, caller, unlockId);
}

export interface StaffLead {
  unlockId: string;
  accountId: string;
  accountName: string | null;
  unlockedAt: string;
  stage: string;
  events: StageEvent[];
}

/** For staff: what happened to this buyer. Never the accounts' private notes. */
export async function leadsOfRequirement(
  em: Em,
  identityUrl: string,
  requirementId: string,
): Promise<{ data: StaffLead[] }> {
  const rows = await sql<Omit<StaffLead, 'accountName'>>(
    em,
    `select u.id as "unlockId", u.account_id as "accountId", u.pipeline_stage as stage,
            to_char(u.unlocked_at at time zone 'UTC', ${ISO}) as "unlockedAt", ${EVENTS}
       from lead_unlocks u
      where u.requirement_id = ? and u.status = 'active' order by u.unlocked_at, u.id`,
    [requirementId],
  );
  let names = new Map<string, string>();
  if (rows.length > 0) {
    try {
      const { data } = await internalGet<{ data: { id: string; displayName: string }[] }>(
        identityUrl,
        `/internal/accounts?ids=${rows.map((r) => r.accountId).join(',')}`,
      );
      names = new Map(data.map((a) => [a.id, a.displayName]));
    } catch {
      // The timeline is still worth showing without names.
    }
  }
  return { data: rows.map((r) => ({ ...r, accountName: names.get(r.accountId) ?? null })) };
}
