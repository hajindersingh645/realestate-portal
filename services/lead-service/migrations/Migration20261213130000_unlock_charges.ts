import { Migration } from '@mikro-orm/migrations';

export class Migration20261213130000_unlock_charges extends Migration {
  override name = 'Migration20261213130000_unlock_charges';

  override up(): void | Promise<void> {
    this.addSql(
      `alter table "lead_unlocks" drop constraint "lead_unlocks_requirement_id_account_id_unique";`,
    );
    // A failed unlock stays on record and may be tried again.
    this.addSql(`create unique index lead_unlocks_account_unique
      on lead_unlocks (requirement_id, account_id) where status <> 'failed'`);
    this.addSql(`alter table "lead_unlocks" alter column "charge_source" drop not null;`);
    // Phase 3's free unlocks count as used quota; nothing is in production (plan D10).
    this.addSql(`update lead_unlocks set charge_source = 'quota' where charge_source = 'free'`);
    this.addSql(`alter table lead_unlocks
      add constraint lead_unlocks_source_check check (charge_source in ('quota', 'points')),
      add constraint lead_unlocks_charged_check check (status <> 'active' or charge_source is not null)`);
    this.addSql(`delete from settings where key = 'lead.unlock.free'`);
  }
}
