import { Migration } from '@mikro-orm/migrations';

/** Posting fees can now be paid, so the message says how. */
export class Migration20261213150000_pay_fee_template extends Migration {
  override name = 'Migration20261213150000_pay_fee_template';

  override up(): void | Promise<void> {
    this.addSql(`update templates set updated_at = now(), body =
        'Hanu.property: your requirement is approved. Pay the posting fee from your dashboard to make it live.'
      where code = 'requirement.pending_payment' and channel = 'sms' and locale = 'en-IN'`);
  }

  override down(): void | Promise<void> {
    this.addSql(`update templates set updated_at = now(), body =
        'Hanu.property: your requirement is approved. It goes live once payment opens; we will let you know.'
      where code = 'requirement.pending_payment' and channel = 'sms' and locale = 'en-IN'`);
  }
}
