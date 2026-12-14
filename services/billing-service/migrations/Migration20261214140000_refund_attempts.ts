import { Migration } from '@mikro-orm/migrations';

export class Migration20261214140000_refund_attempts extends Migration {
  override name = 'Migration20261214140000_refund_attempts';

  override up(): void | Promise<void> {
    // When the refund was last sent to the gateway: an instance claims a pending refund by
    // moving this forward, so two instances never send the same refund at once.
    this.addSql(`alter table refunds add column attempted_at timestamptz not null default now()`);
    this.addSql(`drop index refunds_pending_index`);
    this.addSql(
      `create index refunds_pending_index on refunds (attempted_at) where status = 'pending'`,
    );
  }
}
