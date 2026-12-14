import { Migration } from '@mikro-orm/migrations';

export class Migration20261213120000_invoice_immutable extends Migration {
  override up(): void {
    // An issued invoice is never altered; the service may only record where its PDF went.
    this.addSql(`do $$ begin
      execute format('revoke update, delete, truncate on invoices from %I', current_user || '_app');
      execute format('grant update (pdf_blob) on invoices to %I', current_user || '_app');
    end $$`);
  }
}
