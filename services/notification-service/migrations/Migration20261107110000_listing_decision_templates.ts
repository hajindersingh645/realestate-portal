import { Migration } from '@mikro-orm/migrations';

/** SMS texts for staff decisions on listings. */
export class Migration20261107110000_listing_decision_templates extends Migration {
  override name = 'Migration20261107110000_listing_decision_templates';

  override up(): void | Promise<void> {
    this
      .addSql(`insert into templates (id, code, channel, locale, body, is_active, created_at, updated_at)
      select gen_random_uuid(), t.code, 'sms', 'en-IN', t.body, true, now(), now()
        from (values
          ('listing.live', 'Hanu.property: your listing is approved and live. Buyers can now see it and send enquiries.'),
          ('listing.rejected', 'Hanu.property: your listing was not approved. Reason: {{reason}}. Edit it and resubmit from your dashboard.')
        ) as t(code, body)
      on conflict (code, channel, locale) do nothing`);
  }

  override down(): void | Promise<void> {
    this.addSql(`delete from templates where code like 'listing.%'`);
  }
}
