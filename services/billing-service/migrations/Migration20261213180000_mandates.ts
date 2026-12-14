import { Migration } from '@mikro-orm/migrations';

export class Migration20261213180000_mandates extends Migration {
  override name = 'Migration20261213180000_mandates';

  override up(): void | Promise<void> {
    this.addSql(
      `create table "payment_mandates" ("id" uuid not null, "account_id" uuid not null, "user_id" uuid not null, "order_id" uuid not null, "gateway" text not null default 'razorpay', "gateway_customer_id" text not null, "gateway_mandate_id" text null, "method" text not null, "email" text not null, "phone" text not null, "max_amount" bigint not null, "status" text not null default 'pending', "consented_at" timestamptz not null, primary key ("id"));`,
    );
    this.addSql(`alter table payment_mandates
      add constraint payment_mandates_order_id_unique unique (order_id),
      add constraint payment_mandates_order_fk foreign key (order_id) references orders (id),
      add constraint payment_mandates_status_check check (status in ('pending', 'active', 'cancelled')),
      add constraint payment_mandates_active_check check (status <> 'active' or gateway_mandate_id is not null)`);
    this.addSql(`create unique index payment_mandates_one_active
      on payment_mandates (account_id) where status = 'active'`);
    this.addSql(`alter table "orders" add column "debit_requested_at" timestamptz null;`);
  }
}
