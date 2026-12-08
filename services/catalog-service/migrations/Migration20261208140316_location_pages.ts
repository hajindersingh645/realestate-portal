import { Migration } from '@mikro-orm/migrations';

export class Migration20261208140316_location_pages extends Migration {
  override name = 'Migration20261208140316_location_pages';

  override up(): void | Promise<void> {
    this.addSql(
      `create table "categories" ("id" uuid not null, "kind" text not null, "url_prefix" text not null, "name" text not null, "purpose" text null, "property_kind" text null, "account_type" text null, "is_active" boolean not null default true, "sort" int not null default 0, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`,
    );
    this.addSql(
      `alter table "categories" add constraint "categories_url_prefix_unique" unique ("url_prefix");`,
    );

    this.addSql(
      `create table "seo_pages" ("id" uuid not null, "category_id" uuid not null, "location_id" uuid not null, "enabled" boolean not null default true, "meta_title" text null, "meta_description" text null, "h1" text null, "intro" text null, "content" text null, "faqs" jsonb not null, "updated_by" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`,
    );

    this.addSql(
      `create table "slug_aliases" ("id" uuid not null, "entity_type" text not null, "entity_id" uuid not null, "scope_id" uuid null, "old_slug" text not null, "created_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`,
    );

    // Hand-added: what the entities cannot express.
    this.addSql(
      `alter table "categories" add constraint "categories_url_prefix_check" check ("url_prefix" ~ '^[a-z0-9]+(-[a-z0-9]+)*$');`,
    );
    // A property category names a purpose and a property kind; a directory one an account type.
    // coalesce: a check passes on NULL, and `null in (...)` is NULL.
    this.addSql(
      `alter table "categories" add constraint "categories_target_check" check (coalesce(
         ("kind" = 'property' and "purpose" in ('sale', 'rent')
           and "property_kind" in ('flat', 'house', 'plot', 'commercial') and "account_type" is null)
         or ("kind" = 'directory' and "purpose" is null and "property_kind" is null
           and "account_type" in ('agent', 'consultant', 'agency')), false));`,
    );
    this.addSql(
      `create unique index "categories_property_target_unique" on "categories" ("purpose", "property_kind") where "kind" = 'property' and "deleted_at" is null;`,
    );
    this.addSql(
      `create unique index "categories_directory_target_unique" on "categories" ("account_type") where "kind" = 'directory' and "deleted_at" is null;`,
    );

    this.addSql(
      `alter table "seo_pages" add constraint "seo_pages_faqs_check" check (jsonb_typeof("faqs") = 'array');`,
    );
    this.addSql(
      `alter table "seo_pages" add constraint "seo_pages_category_id_foreign" foreign key ("category_id") references "categories" ("id");`,
    );
    this.addSql(
      `alter table "seo_pages" add constraint "seo_pages_location_id_foreign" foreign key ("location_id") references "locations" ("id");`,
    );
    this.addSql(
      `create unique index "seo_pages_page_unique" on "seo_pages" ("category_id", "location_id") where "deleted_at" is null;`,
    );
    this.addSql(`create index "seo_pages_location_id_index" on "seo_pages" ("location_id");`);

    this.addSql(
      `alter table "slug_aliases" add constraint "slug_aliases_entity_type_check" check ("entity_type" in ('location', 'category'));`,
    );
    this.addSql(
      `create unique index "slug_aliases_slug_unique" on "slug_aliases" ("entity_type", "scope_id", "old_slug") nulls not distinct where "deleted_at" is null;`,
    );
  }

  override down(): void | Promise<void> {
    this.addSql(`drop table if exists "seo_pages" cascade;`);
    this.addSql(`drop table if exists "categories" cascade;`);
    this.addSql(`drop table if exists "slug_aliases" cascade;`);
  }
}
