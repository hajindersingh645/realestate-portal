import { Migration } from '@mikro-orm/migrations';

/** Private owners: a fourth side at sign-up, with a role that lists property and nothing else. */
export class Migration20261106120000_owner_side extends Migration {
  override name = 'Migration20261106120000_owner_side';

  override up(): void | Promise<void> {
    this.addSql(`alter table users drop constraint users_registered_as_check,
      add constraint users_registered_as_check
        check (registered_as in ('buyer', 'owner', 'professional', 'staff'))`);
    this.addSql(`insert into roles (id, key, name, is_system, created_at, updated_at)
      values (gen_random_uuid(), 'owner', 'Owner', true, now(), now())`);
    this.addSql(`insert into permissions (key) values ('listing.create'), ('listing.manage_own')
      on conflict do nothing`);
    this.addSql(`insert into role_permissions (role_id, permission_key)
      select id, unnest(array['listing.create', 'listing.manage_own']) from roles where key = 'owner'`);
  }

  override down(): void | Promise<void> {
    this.addSql(
      `delete from role_permissions where role_id = (select id from roles where key = 'owner')`,
    );
    this.addSql(`delete from roles where key = 'owner'`);
    this.addSql(`alter table users drop constraint users_registered_as_check,
      add constraint users_registered_as_check
        check (registered_as in ('buyer', 'professional', 'staff'))`);
  }
}
