import { Migration } from '@mikro-orm/migrations';

export class Migration20261213160000_requirement_order extends Migration {
  override name = 'Migration20261213160000_requirement_order';

  override up(): void | Promise<void> {
    this.addSql(`alter table "requirements" add column "order_id" uuid null;`);
  }

  override down(): void | Promise<void> {
    this.addSql(`alter table "requirements" drop column "order_id";`);
  }
}
