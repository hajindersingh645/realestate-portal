import { Migration } from '@mikro-orm/migrations';

/** SMS to a buyer when a professional takes their contact. */
export class Migration20261213100000_lead_unlocked_template extends Migration {
  override name = 'Migration20261213100000_lead_unlocked_template';

  override up(): void | Promise<void> {
    this
      .addSql(`insert into templates (id, code, channel, locale, body, is_active, created_at, updated_at)
      values (gen_random_uuid(), 'lead.unlocked', 'sms', 'en-IN',
        'Hanu.property: {{name}} unlocked your requirement and may contact you. See who in your dashboard.',
        true, now(), now())
      on conflict (code, channel, locale) do nothing`);
  }

  override down(): void | Promise<void> {
    this.addSql(`delete from templates where code = 'lead.unlocked'`);
  }
}
