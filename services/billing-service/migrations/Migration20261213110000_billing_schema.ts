import { appendOnlySql } from '@hanu/service-kit';
import { Migration } from '@mikro-orm/migrations';

export class Migration20261213110000_billing_schema extends Migration {
  override name = 'Migration20261213110000_billing_schema';

  override up(): void | Promise<void> {
    this.addSql(
      `create table "charges" ("id" uuid not null, "idempotency_key" text not null, "account_id" uuid null, "action" text null, "reference_id" uuid null, "source" text null, "subscription_id" uuid null, "points" int not null default 0, "status" text not null, "decline_reason" text null, "created_at" timestamptz not null default now(), "refunded_at" timestamptz null, primary key ("id"));`,
    );
    this.addSql(
      `alter table "charges" add constraint "charges_idempotency_key_unique" unique ("idempotency_key");`,
    );

    this.addSql(
      `create table "invoices" ("id" uuid not null, "kind" text not null default 'invoice', "order_id" uuid not null, "refund_id" uuid null, "ref_invoice_id" uuid null, "number" text not null, "currency" text not null, "seller" jsonb not null, "customer" jsonb not null, "lines" jsonb not null, "tax" jsonb not null, "total_amount" bigint not null, "pdf_blob" text null, "issued_at" timestamptz not null default now(), primary key ("id"));`,
    );
    this.addSql(
      `alter table "invoices" add constraint "invoices_number_unique" unique ("number");`,
    );

    this.addSql(
      `create table "invoice_counters" ("series" text not null, "financial_year" text not null, "last_number" int not null, primary key ("series", "financial_year"));`,
    );

    this.addSql(
      `create table "orders" ("id" uuid not null, "user_id" uuid not null, "account_id" uuid null, "purpose" text not null, "item" jsonb not null, "reference_id" uuid null, "currency" text not null, "amount" bigint not null, "tax_amount" bigint not null, "total_amount" bigint not null, "billing_details" jsonb not null, "status" text not null default 'created', "idempotency_key" text not null, "gateway" text not null default 'razorpay', "gateway_order_id" text null, "created_at" timestamptz not null default now(), primary key ("id"));`,
    );
    this.addSql(
      `create index "orders_status_created_at_index" on "orders" ("status", "created_at");`,
    );
    this.addSql(
      `alter table "orders" add constraint "orders_gateway_order_id_unique" unique ("gateway_order_id");`,
    );
    this.addSql(
      `alter table "orders" add constraint "orders_user_id_idempotency_key_unique" unique ("user_id", "idempotency_key");`,
    );

    this.addSql(
      `create table "payments" ("id" uuid not null, "order_id" uuid not null, "gateway_payment_id" text not null, "status" text not null, "method" text null, "amount" bigint not null, "raw" jsonb not null, "created_at" timestamptz not null default now(), primary key ("id"));`,
    );
    this.addSql(
      `alter table "payments" add constraint "payments_gateway_payment_id_unique" unique ("gateway_payment_id");`,
    );

    this.addSql(
      `create table "plans" ("id" uuid not null, "code" text not null, "version" int not null, "name" text not null, "account_types" text[] not null, "limits" jsonb not null, "is_current" boolean not null default true, "is_active" boolean not null default true, "sort" int not null default 0, "created_by" uuid null, "created_at" timestamptz not null default now(), primary key ("id"));`,
    );
    this.addSql(
      `alter table "plans" add constraint "plans_code_version_unique" unique ("code", "version");`,
    );

    this.addSql(
      `create table "plan_prices" ("id" uuid not null, "plan_id" uuid not null, "interval" text not null, "amount" bigint not null, "is_active" boolean not null default true, "created_by" uuid null, "created_at" timestamptz not null default now(), primary key ("id"));`,
    );

    this.addSql(
      `create table "point_ledger" ("id" uuid not null, "account_id" uuid not null, "lot_id" uuid not null, "charge_id" uuid null, "delta" int not null, "reason" text not null, "created_by" uuid null, "created_at" timestamptz not null default now(), primary key ("id"));`,
    );
    this.addSql(
      `create index "point_ledger_account_id_created_at_index" on "point_ledger" ("account_id", "created_at");`,
    );

    this.addSql(
      `create table "point_lots" ("id" uuid not null, "account_id" uuid not null, "points_total" int not null, "points_remaining" int not null, "expires_at" timestamptz not null, "order_id" uuid null, "refund_charge_id" uuid null, "reward_key" text null, "granted_by" uuid null, "grant_reason" text null, "created_at" timestamptz not null default now(), primary key ("id"));`,
    );
    this.addSql(
      `create index "point_lots_account_id_expires_at_index" on "point_lots" ("account_id", "expires_at");`,
    );
    this.addSql(
      `alter table "point_lots" add constraint "point_lots_id_account_id_unique" unique ("id", "account_id");`,
    );

    this.addSql(
      `create table "point_packs" ("id" uuid not null, "points" int not null, "price" bigint not null, "is_active" boolean not null default true, "created_by" uuid null, "created_at" timestamptz not null default now(), "retired_by" uuid null, "retired_at" timestamptz null, primary key ("id"));`,
    );

    this.addSql(
      `create table "subscriptions" ("id" uuid not null, "account_id" uuid not null, "plan_price_id" uuid not null, "order_id" uuid not null, "status" text not null default 'active', "period_start" timestamptz not null, "period_end" timestamptz not null, "limits" jsonb not null, "lead_unlocks_used" int not null default 0, "auto_renew" boolean not null default false, "expired_event_at" timestamptz null, primary key ("id"));`,
    );
    this.addSql(
      `create index "subscriptions_account_id_period_end_index" on "subscriptions" ("account_id", "period_end");`,
    );
    this.addSql(
      `alter table "subscriptions" add constraint "subscriptions_order_id_unique" unique ("order_id");`,
    );

    this.addSql(
      `create table "webhook_events" ("id" uuid not null, "gateway" text not null, "event_id" text not null, "payload" jsonb not null, "processed_at" timestamptz null, primary key ("id"));`,
    );
    this.addSql(
      `alter table "webhook_events" add constraint "webhook_events_gateway_event_id_unique" unique ("gateway", "event_id");`,
    );
    // Hand-added: rules an entity cannot express (architecture §9.1).
    this.addSql(`alter table plans
      add constraint plans_prices_check check (version > 0 and cardinality(account_types) > 0
        and coalesce((limits->>'leadUnlocks')::int >= 0 and (limits->>'activeListings')::int >= 0, false))`);
    this.addSql(`create unique index plans_current_unique on plans (code) where is_current`);
    this.addSql(`alter table plan_prices
      add constraint plan_prices_interval_check check ("interval" in ('monthly', 'quarterly', 'yearly')),
      add constraint plan_prices_amount_check check (amount > 0),
      add constraint plan_prices_plan_fk foreign key (plan_id) references plans (id)`);
    this.addSql(
      `create unique index plan_prices_active_unique on plan_prices (plan_id, "interval") where is_active`,
    );
    this.addSql(
      `alter table point_packs add constraint point_packs_positive_check check (points > 0 and price > 0)`,
    );
    this.addSql(`alter table subscriptions
      add constraint subscriptions_status_check check (status in ('active', 'cancelled')),
      add constraint subscriptions_period_check check (period_end > period_start),
      add constraint subscriptions_used_check check (lead_unlocks_used >= 0),
      add constraint subscriptions_price_fk foreign key (plan_price_id) references plan_prices (id),
      add constraint subscriptions_no_overlap exclude using gist
        (account_id with =, tstzrange(period_start, period_end) with &&) where (status = 'active')`);
    this.addSql(`alter table point_lots
      add constraint point_lots_remaining_check check (points_total > 0 and points_remaining between 0 and points_total),
      add constraint point_lots_origin_check check (num_nonnulls(order_id, refund_charge_id, reward_key, granted_by) = 1),
      add constraint point_lots_order_fk foreign key (order_id) references orders (id),
      add constraint point_lots_charge_fk foreign key (refund_charge_id) references charges (id)`);
    this.addSql(
      `create unique index point_lots_order_unique on point_lots (order_id) where order_id is not null`,
    );
    this.addSql(
      `create unique index point_lots_refund_unique on point_lots (refund_charge_id) where refund_charge_id is not null`,
    );
    this.addSql(
      `create unique index point_lots_reward_unique on point_lots (reward_key) where reward_key is not null`,
    );
    this.addSql(`alter table point_ledger
      add constraint point_ledger_delta_check check (delta <> 0),
      add constraint point_ledger_lot_fk foreign key (lot_id, account_id) references point_lots (id, account_id),
      add constraint point_ledger_charge_fk foreign key (charge_id) references charges (id)`);
    this.addSql(`alter table charges
      add constraint charges_status_check check (status in ('applied', 'declined', 'refunded')),
      add constraint charges_source_check check (source in ('quota', 'points')),
      add constraint charges_points_check check (points >= 0),
      add constraint charges_subscription_fk foreign key (subscription_id) references subscriptions (id),
      add constraint charges_applied_check check (status <> 'applied'
        or coalesce(account_id is not null and action is not null and source is not null, false))`);
    this.addSql(`alter table orders
      add constraint orders_purpose_check check (purpose in ('subscription', 'point_pack', 'requirement_fee')),
      add constraint orders_status_check check (status in ('created', 'paid', 'failed', 'expired')),
      add constraint orders_total_check check (total_amount > 0 and amount >= 0 and tax_amount >= 0
        and total_amount = amount + tax_amount)`);
    // Plan ruling 6: one open or paid fee order per requirement.
    this.addSql(`create unique index orders_fee_unique on orders (reference_id)
      where purpose = 'requirement_fee' and status in ('created', 'paid')`);
    this.addSql(
      `alter table payments add constraint payments_order_fk foreign key (order_id) references orders (id)`,
    );
    this.addSql(`alter table invoices
      add constraint invoices_kind_check check (kind in ('invoice', 'credit_note')),
      add constraint invoices_order_fk foreign key (order_id) references orders (id)`);
    this.addSql(
      `create unique index invoices_order_unique on invoices (order_id) where kind = 'invoice'`,
    );
    this.addSql(
      `create unique index invoices_refund_unique on invoices (refund_id) where refund_id is not null`,
    );

    this.addSql(`insert into settings (key, version, value) values
      ('requirement.fee', 1, '"50000"'),
      ('points.unlockCost', 1, '500'),
      ('points.listingCost', 1, '200'),
      ('points.validityMonths', 1, '12'),
      ('tax', 1, '{"ratePercent": 18, "splitWithinState": true}'),
      ('seller.registrations', 1, '[{"legalName": "PLACEHOLDER Pvt Ltd", "address": "PLACEHOLDER, Mohali", "stateCode": "03", "gstin": "03AAAAA0000A1Z5", "pan": "AAAAA0000A", "sac": "998599", "invoicePrefix": "HP", "isDefault": true}]'),
      ('subscription.renewalMode', 1, '"manual"')`);

    this.addSql(appendOnlySql(['point_ledger']));
    // What is sold is never edited: the service may only retire a row (architecture §9.4).
    this.addSql(`do $$ begin
      execute format('revoke update, delete, truncate on plans, plan_prices, point_packs from %I', current_user || '_app');
      execute format('grant update (is_active, is_current) on plans to %I', current_user || '_app');
      execute format('grant update (is_active) on plan_prices to %I', current_user || '_app');
      execute format('grant update (is_active, retired_by, retired_at) on point_packs to %I', current_user || '_app');
    end $$`);
  }

  override down(): void | Promise<void> {
    this.addSql(`drop table if exists "charges" cascade;`);
    this.addSql(`drop table if exists "invoices" cascade;`);
    this.addSql(`drop table if exists "invoice_counters" cascade;`);
    this.addSql(`drop table if exists "orders" cascade;`);
    this.addSql(`drop table if exists "payments" cascade;`);
    this.addSql(`drop table if exists "plans" cascade;`);
    this.addSql(`drop table if exists "plan_prices" cascade;`);
    this.addSql(`drop table if exists "point_ledger" cascade;`);
    this.addSql(`drop table if exists "point_lots" cascade;`);
    this.addSql(`drop table if exists "point_packs" cascade;`);
    this.addSql(`drop table if exists "subscriptions" cascade;`);
    this.addSql(`drop table if exists "webhook_events" cascade;`);
  }
}
