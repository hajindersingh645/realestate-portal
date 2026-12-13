import { EXCHANGES, type AccountType } from '@hanu/contracts';
import { audit, NotFoundError, sql, uuidv7, type Actor, type Em } from '@hanu/service-kit';

export type Interval = 'monthly' | 'quarterly' | 'yearly';

export interface PlanLimits {
  leadUnlocks: number;
  activeListings: number;
}

/** Money is a string of minor units on the wire, as in the other services. */
export interface PriceInput {
  interval: Interval;
  amount: string;
}

export interface PlanInput {
  code: string;
  name: string;
  accountTypes: AccountType[];
  limits: PlanLimits;
  sort?: number;
  prices: PriceInput[];
}

export interface PlanView {
  id: string;
  code: string;
  version: number;
  name: string;
  accountTypes: AccountType[];
  limits: PlanLimits;
  sort: number;
  isCurrent: boolean;
  isActive: boolean;
  prices: (PriceInput & { id: string })[];
}

export interface PackView {
  id: string;
  points: number;
  price: string;
  isActive: boolean;
}

const PLAN = `p.id, p.code, p.version, p.name, p.account_types as "accountTypes", p.limits, p.sort,
  p.is_current as "isCurrent", p.is_active as "isActive",
  coalesce((select json_agg(json_build_object('id', pp.id, 'interval', pp."interval",
                  'amount', pp.amount::text) order by pp.amount)
     from plan_prices pp where pp.plan_id = p.id and pp.is_active), '[]') as prices`;
const PACK = 'id, points, price::text as price, is_active as "isActive"';

const record = async (
  tx: Em,
  actor: Actor,
  action: string,
  targetType: string,
  targetId: string,
  after: unknown,
): Promise<void> => {
  await audit(tx, EXCHANGES.billing, actor, { action, targetType, targetId, diff: { after } });
};

async function plans(em: Em, where: string, params: unknown[] = []): Promise<PlanView[]> {
  return await sql<PlanView>(
    em,
    `select ${PLAN} from plans p where ${where} order by p.sort, p.code, p.version desc`,
    params,
  );
}

async function onePlan(em: Em, id: string): Promise<PlanView> {
  const [plan] = await plans(em, 'p.id = ?', [id]);
  if (plan === undefined) throw new NotFoundError('Plan not found');
  return plan;
}

/** What is on sale. */
export async function listPlans(em: Em): Promise<PlanView[]> {
  return await plans(em, 'p.is_current and p.is_active');
}

export async function listPlansForStaff(em: Em): Promise<PlanView[]> {
  return await plans(em, 'true');
}

async function insertPrice(tx: Em, actor: Actor, planId: string, price: PriceInput): Promise<void> {
  await sql(
    tx,
    `insert into plan_prices (id, plan_id, "interval", amount, created_by) values (?, ?, ?, ?, ?)`,
    [uuidv7(), planId, price.interval, price.amount, actor.userId],
  );
}

/**
 * The next version of a plan, or its first. Earlier versions stay for those who bought them.
 * Two staff at once: the unique rules refuse the second.
 */
export async function createPlanVersion(em: Em, actor: Actor, input: PlanInput): Promise<PlanView> {
  return await em.transactional(async (tx) => {
    await sql(tx, 'update plans set is_current = false where code = ? and is_current', [
      input.code,
    ]);
    const id = uuidv7();
    await sql(
      tx,
      `insert into plans (id, code, version, name, account_types, limits, sort, created_by)
       select ?, ?, coalesce(max(version), 0) + 1, ?, ?::text[], ?::jsonb, ?, ?
         from plans where code = ?`,
      [
        id,
        input.code,
        input.name,
        `{${input.accountTypes.join(',')}}`,
        JSON.stringify(input.limits),
        input.sort ?? 0,
        actor.userId,
        input.code,
      ],
    );
    for (const price of input.prices) await insertPrice(tx, actor, id, price);
    await record(tx, actor, 'plan.created', 'plan', id, input);
    return await onePlan(tx, id);
  });
}

/** The old price is retired, not changed: orders and subscriptions point at it. */
export async function setPlanPrice(
  em: Em,
  actor: Actor,
  planId: string,
  price: PriceInput,
): Promise<PlanView> {
  return await em.transactional(async (tx) => {
    const [plan] = await sql(tx, 'select 1 from plans where id = ? and is_current', [planId]);
    if (plan === undefined) throw new NotFoundError('Plan not found');
    await sql(
      tx,
      'update plan_prices set is_active = false where plan_id = ? and "interval" = ? and is_active',
      [planId, price.interval],
    );
    await insertPrice(tx, actor, planId, price);
    await record(tx, actor, 'plan.priced', 'plan', planId, price);
    return await onePlan(tx, planId);
  });
}

export async function setPlanActive(
  em: Em,
  actor: Actor,
  planId: string,
  isActive: boolean,
): Promise<PlanView> {
  return await em.transactional(async (tx) => {
    const [row] = await sql(
      tx,
      'update plans set is_active = ? where id = ? and is_current returning id',
      [isActive, planId],
    );
    if (row === undefined) throw new NotFoundError('Plan not found');
    await record(tx, actor, 'plan.updated', 'plan', planId, { isActive });
    return await onePlan(tx, planId);
  });
}

export async function listPacks(em: Em): Promise<PackView[]> {
  return await sql<PackView>(em, `select ${PACK} from point_packs where is_active order by price`);
}

export async function listPacksForStaff(em: Em): Promise<PackView[]> {
  return await sql<PackView>(em, `select ${PACK} from point_packs order by is_active desc, price`);
}

export async function createPackForStaff(
  em: Em,
  actor: Actor,
  input: { points: number; price: string },
): Promise<PackView> {
  return await em.transactional(async (tx) => {
    const [pack] = await sql<PackView>(
      tx,
      `insert into point_packs (id, points, price, created_by) values (?, ?, ?, ?) returning ${PACK}`,
      [uuidv7(), input.points, input.price, actor.userId],
    );
    if (pack === undefined) throw new Error('point pack insert returned no row');
    await record(tx, actor, 'point_pack.created', 'point_pack', pack.id, input);
    return pack;
  });
}

export async function retirePack(em: Em, actor: Actor, id: string): Promise<PackView> {
  return await em.transactional(async (tx) => {
    const [pack] = await sql<PackView>(
      tx,
      `update point_packs set is_active = false, retired_by = ?, retired_at = now()
        where id = ? and is_active returning ${PACK}`,
      [actor.userId, id],
    );
    if (pack === undefined) throw new NotFoundError('Point pack not found');
    await record(tx, actor, 'point_pack.retired', 'point_pack', id, { isActive: false });
    return pack;
  });
}
