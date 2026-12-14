import { appendOnlySql } from '@hanu/service-kit';
import { Migration } from '@mikro-orm/migrations';

export class Migration20261214100000_lead_disputes extends Migration {
  override name = 'Migration20261214100000_lead_disputes';

  override up(): void | Promise<void> {
    this.addSql(
      `create table "lead_disputes" ("id" uuid not null, "unlock_id" uuid not null references "lead_unlocks" ("id"), "parent_dispute_id" uuid null references "lead_disputes" ("id"), "raised_by_user_id" uuid null, "reason_code" text not null, "detail" text null, "status" text not null default 'open', "outcome_code" text null, "decided_by" uuid null, "decided_at" timestamptz null, "decision_note" text null, "created_at" timestamptz not null, primary key ("id"));`,
    );
    this.addSql(`alter table lead_disputes add constraint lead_disputes_status_check
      check (status in ('open', 'investigating', 'approved', 'rejected'))`);
    // A decided dispute says who decided, when and how; an open one says none of it.
    this.addSql(`alter table lead_disputes add constraint lead_disputes_decision_check
      check ((status in ('approved', 'rejected')) =
             (outcome_code is not null and decided_at is not null))`);
    // Raised by a professional, or opened by staff as part of a fake-lead case.
    this.addSql(`alter table lead_disputes add constraint lead_disputes_origin_check
      check ((raised_by_user_id is null) <> (parent_dispute_id is null))`);
    this.addSql(`create unique index lead_disputes_one_open on lead_disputes (unlock_id)
      where status in ('open', 'investigating')`);
    this.addSql(
      `create index "lead_disputes_status_created_at_index" on "lead_disputes" ("status", "created_at");`,
    );
    this.addSql(
      `create table "lead_dispute_entries" ("id" uuid not null, "dispute_id" uuid not null references "lead_disputes" ("id"), "actor_user_id" uuid not null, "action_code" text not null, "note" text null, "created_at" timestamptz not null, primary key ("id"));`,
    );
    this.addSql(
      `create index "lead_dispute_entries_dispute_id_created_at_index" on "lead_dispute_entries" ("dispute_id", "created_at");`,
    );
    this.addSql(appendOnlySql(['lead_dispute_entries']));
    this.addSql(`insert into settings (key, version, value) values ('dispute.windowDays', 1, '7')`);
  }
}
