import { DriverException, type Constructor, type EntityClass } from '@mikro-orm/core';
import { Migrator, type Migration } from '@mikro-orm/migrations';
import { defineConfig, MikroORM, type EntityManager } from '@mikro-orm/postgresql';

export type Orm = MikroORM;
export type Em = EntityManager;

export interface OrmOptions {
  clientUrl: string;
  schema: string;
  entities: EntityClass<unknown>[];
  /** Migration classes, oldest first. Passed in directly so nothing is loaded from disk at runtime. */
  migrations?: Constructor<Migration>[];
}

export async function createOrm(options: OrmOptions): Promise<Orm> {
  return await MikroORM.init(
    defineConfig({
      clientUrl: options.clientUrl,
      schema: options.schema,
      entities: options.entities,
      // A NULL column loads as `undefined`, so `field?: Date` on an entity is what you get back.
      forceUndefined: true,
      extensions: [Migrator],
      migrations: {
        migrationsList: options.migrations ?? [],
        tableName: 'mikro_orm_migrations',
        transactional: true,
        snapshot: false, // migrations are written by hand; no schema snapshot file on disk
      },
    }),
  );
}

/** Raw SQL with `?` placeholders, executed in `em`'s current transaction if it has one. */
export async function sql<T = Record<string, unknown>>(
  em: Em,
  query: string,
  params: unknown[] = [],
): Promise<T[]> {
  try {
    const rows: unknown = await em
      .getConnection()
      .execute(query, params, 'all', em.getTransactionContext());
    return rows as T[];
  } catch (error: unknown) {
    // The raw connection does not translate driver errors. Do it here, so a unique or
    // foreign-key violation from raw SQL is the same typed exception an entity flush throws.
    if (error instanceof Error && !(error instanceof DriverException)) {
      throw em.getPlatform().getExceptionConverter().convertException(error);
    }
    throw error;
  }
}

/** The most a public count reports exactly; beyond it the answer is "more". */
export const COUNT_CAP = 1000;

/**
 * Counts rows of `fromWhere` (everything after `select 1`), reading at most `COUNT_CAP + 1` rows,
 * so a count is never a full scan of a large table.
 */
export async function countUpTo(
  em: Em,
  fromWhere: string,
  params: unknown[],
): Promise<{ count: number; more: boolean }> {
  const [row] = await sql<{ n: number }>(
    em,
    `select count(*)::int as n from (select 1 ${fromWhere} limit ${String(COUNT_CAP + 1)}) t`,
    params,
  );
  const n = row?.n ?? 0;
  return { count: Math.min(n, COUNT_CAP), more: n > COUNT_CAP };
}

/** Postgres array literal for `?::uuid[]`, or null. A JS array would expand into several `?`. */
export const pgArray = (ids: string | undefined): string | null =>
  ids === undefined ? null : `{${ids}}`;

/**
 * Migration SQL that takes UPDATE, DELETE and TRUNCATE on `tables` away from the service's
 * runtime role, so rows can be added but never changed. Migrations run as the schema owner
 * `svc_<s>`; the runtime role is `svc_<s>_app` (see infra/postgres/init.sql).
 * `tables` must be constants written in code, never input.
 */
export function appendOnlySql(tables: readonly string[]): string {
  return `do $$ begin
     execute format('revoke update, delete, truncate on ${tables.join(', ')} from %I', current_user || '_app');
   end $$`;
}

/** Migration SQL that gives the runtime role data access to every table that exists now. */
export const GRANT_RUNTIME_SQL = `do $$ begin
   execute format('grant select, insert, update, delete on all tables in schema %I to %I',
                  current_schema(), current_user || '_app');
 end $$`;

/** Tables every service owns. Each service's first migration runs these. */
export const INFRA_STATEMENTS: readonly string[] = [
  `create table if not exists outbox_events (
     id uuid primary key,
     exchange text not null,
     routing_key text not null,
     envelope jsonb not null,
     created_at timestamptz not null default now(),
     sent_at timestamptz
   )`,
  `create index if not exists outbox_events_unsent on outbox_events (created_at) where sent_at is null`,
  `create table if not exists inbox_events (
     event_id uuid not null,
     consumer text not null,
     received_at timestamptz not null default now(),
     primary key (event_id, consumer)
   )`,
  `create table if not exists idempotency_keys (
     scope text not null,
     key text not null,
     request_hash text not null,
     status text not null check (status in ('in_progress', 'done')),
     response jsonb,
     created_at timestamptz not null default now(),
     primary key (scope, key)
   )`,
  `create table if not exists settings (
     key text not null,
     version integer not null,
     value jsonb not null,
     changed_by uuid,
     changed_at timestamptz not null default now(),
     primary key (key, version)
   )`,
  `create table if not exists state_transitions (
     id uuid primary key,
     entity_type text not null,
     entity_id uuid not null,
     from_state text,
     to_state text not null,
     actor_user_id uuid,
     reason text,
     created_at timestamptz not null default now()
   )`,
  `create index if not exists state_transitions_entity
     on state_transitions (entity_type, entity_id, created_at)`,
  appendOnlySql(['settings', 'state_transitions']),
];
