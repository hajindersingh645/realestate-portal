import { Migration } from '@mikro-orm/migrations';

/** The professional's logo: private upload, public copy only while approved. */
export class Migration20261107120000_account_logo extends Migration {
  override name = 'Migration20261107120000_account_logo';

  override up(): void | Promise<void> {
    this.addSql(
      `alter table "accounts" add "logo_blob_name" text null, add "logo_public_name" text null, add "logo_url" text null;`,
    );
    this.addSql(`alter table accounts add constraint accounts_logo_public_check
      check ((logo_public_name is null) = (logo_url is null))`);
  }

  override down(): void | Promise<void> {
    this.addSql(
      `alter table "accounts" drop column "logo_blob_name", drop column "logo_public_name", drop column "logo_url";`,
    );
  }
}
