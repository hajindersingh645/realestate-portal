import { Migration } from '@mikro-orm/migrations';

export class Migration20261213170000_listing_slots extends Migration {
  override name = 'Migration20261213170000_listing_slots';

  override up(): void | Promise<void> {
    this.addSql(
      'alter table listing_activations drop constraint listing_activations_slot_type_check',
    );
    // Phase 3's free periods: nothing is in production (plan D10).
    this.addSql(`update listing_activations a
        set slot_type = case when l.account_id is null then 'owner' else 'plan' end
       from listings l where l.id = a.listing_id and a.slot_type = 'free'`);
    this.addSql(`alter table listing_activations add constraint listing_activations_slot_type_check
      check (slot_type in ('plan', 'points', 'owner'))`);
    this.addSql(`delete from settings where key = 'listing.activation.free'`);
    this.addSql(
      `insert into settings (key, version, value) values ('listing.owner.activeLimit', 1, '1')`,
    );
  }
}
