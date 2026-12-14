import { Migration } from '@mikro-orm/migrations';

export class Migration20261214130000_refunds extends Migration {
  override name = 'Migration20261214130000_refunds';

  override up(): void | Promise<void> {
    this.addSql(
      `create table "refunds" ("id" uuid not null, "order_id" uuid not null references "orders" ("id"), "payment_id" uuid not null references "payments" ("id"), "amount" bigint not null, "reason" text not null, "status" text not null default 'pending', "gateway_refund_id" text null, "requested_by" uuid null, "created_at" timestamptz not null default now(), "processed_at" timestamptz null, primary key ("id"));`,
    );
    this.addSql(`alter table refunds
      add constraint refunds_amount_check check (amount > 0),
      add constraint refunds_status_check check (status in ('pending', 'processed', 'failed')),
      add constraint refunds_processed_check check ((status = 'processed') = (processed_at is not null))`);
    this.addSql(
      `create unique index refunds_gateway_unique on refunds (gateway_refund_id) where gateway_refund_id is not null`,
    );
    this.addSql(`create index refunds_order_index on refunds (order_id)`);
    this.addSql(
      `create index refunds_pending_index on refunds (created_at) where status = 'pending'`,
    );
    this.addSql(
      `alter table invoices add constraint invoices_refund_fk foreign key (refund_id) references refunds (id)`,
    );
  }
}
