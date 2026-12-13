import { appendOnlySql } from '@hanu/service-kit';
import { Migration } from '@mikro-orm/migrations';

export class Migration20261213140000_lead_pipeline extends Migration {
  override name = 'Migration20261213140000_lead_pipeline';

  override up(): void | Promise<void> {
    this.addSql(
      `alter table "lead_unlocks" add column "pipeline_stage" text not null default 'new';`,
    );
    this.addSql(`alter table lead_unlocks add constraint lead_unlocks_stage_check check
      (pipeline_stage in ('new', 'contacted', 'interested', 'site_visit', 'negotiation', 'closed', 'lost'))`);
    this.addSql(
      `create table "lead_stage_events" ("id" uuid not null, "unlock_id" uuid not null references "lead_unlocks" ("id"), "stage" text not null, "lost_reason_code" text null, "note" text null, "user_id" uuid not null, "created_at" timestamptz not null, primary key ("id"));`,
    );
    this.addSql(
      `alter table "lead_stage_events" add constraint "lead_stage_events_unlock_id_stage_unique" unique ("unlock_id", "stage");`,
    );
    this.addSql(`alter table lead_stage_events add constraint lead_stage_events_reason_check
      check ((stage = 'lost') = (lost_reason_code is not null))`);
    this.addSql(
      `create table "lead_notes" ("id" uuid not null, "unlock_id" uuid not null references "lead_unlocks" ("id"), "user_id" uuid not null, "body" text not null, "created_at" timestamptz not null, primary key ("id"));`,
    );
    this.addSql(
      `create index "lead_notes_unlock_id_created_at_index" on "lead_notes" ("unlock_id", "created_at");`,
    );
    this.addSql(appendOnlySql(['lead_stage_events']));
  }
}
