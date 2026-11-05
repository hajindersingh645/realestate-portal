import { Migration } from '@mikro-orm/migrations';

/** Listings, their media, live periods, enquiries and staff flags (architecture §8.1). */

export class Migration20261105130645_listing_schema extends Migration {
  override name = 'Migration20261105130645_listing_schema';

  override up(): void | Promise<void> {
    this.addSql(
      `create table "listings" ("id" uuid not null, "account_id" uuid null, "created_by" uuid not null, "status" text not null default 'draft', "purpose" text not null, "property_type_id" uuid not null, "title" text not null, "slug" text not null, "description" text not null, "city_id" uuid not null, "locality_id" uuid null, "project_name" text null, "address" text null, "price" bigint not null, "price_negotiable" boolean not null default false, "bedrooms" int null, "area_value" numeric(12,2) not null, "area_unit" text not null, "area_normalized" numeric(14,2) not null, "attributes" jsonb not null default '{}', "amenities" text[] not null default '{}', "project_license_number" text null, "dedupe_hash" text null, "submitted_at" timestamptz null, "published_at" timestamptz null, "expires_at" timestamptz null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`,
    );
    this.addSql(`alter table "listings" add constraint "listings_slug_unique" unique ("slug");`);
    this.addSql(
      `create index "listings_property_type_id_index" on "listings" ("property_type_id");`,
    );
    this.addSql(`create index "listings_locality_id_index" on "listings" ("locality_id");`);
    this.addSql(`create index "listings_city_id_index" on "listings" ("city_id");`);
    this.addSql(
      `create index "listings_created_by_created_at_index" on "listings" ("created_by", "created_at");`,
    );
    this.addSql(
      `create index "listings_account_id_created_at_index" on "listings" ("account_id", "created_at");`,
    );
    this.addSql(
      `create index "listings_status_published_at_id_index" on "listings" ("status", "published_at", "id");`,
    );

    this.addSql(
      `create table "listing_activations" ("id" uuid not null, "listing_id" uuid not null, "seq" int not null, "slot_type" text not null, "starts_at" timestamptz not null, "ends_at" timestamptz null, "ended_reason" text null, primary key ("id"));`,
    );
    this.addSql(
      `alter table "listing_activations" add constraint "listing_activations_listing_id_seq_unique" unique ("listing_id", "seq");`,
    );

    this.addSql(
      `create table "listing_enquiries" ("id" uuid not null, "listing_id" uuid not null, "user_id" uuid not null, "message" text not null, "created_on" date not null, "created_at" timestamptz not null, primary key ("id"));`,
    );
    this.addSql(
      `create index "listing_enquiries_listing_id_created_at_index" on "listing_enquiries" ("listing_id", "created_at");`,
    );
    this.addSql(
      `alter table "listing_enquiries" add constraint "listing_enquiries_listing_id_user_id_created_on_unique" unique ("listing_id", "user_id", "created_on");`,
    );

    this.addSql(
      `create table "listing_flags" ("id" uuid not null, "listing_id" uuid not null, "kind" text not null, "reporter_user_id" uuid null, "matched_listing_id" uuid null, "reason_code" text null, "detail" text null, "status" text not null default 'open', "resolved_by" uuid null, "resolved_at" timestamptz null, "created_at" timestamptz not null, primary key ("id"));`,
    );
    this.addSql(
      `create index "listing_flags_status_created_at_index" on "listing_flags" ("status", "created_at");`,
    );

    this.addSql(
      `create table "listing_media" ("id" uuid not null, "listing_id" uuid not null, "kind" text not null, "blob_name" text not null, "public_blob_name" text null, "content_type" text not null, "bytes" int not null, "content_hash" text null, "sort" int not null default 0, "created_at" timestamptz not null, primary key ("id"));`,
    );
    this.addSql(
      `create index "listing_media_content_hash_index" on "listing_media" ("content_hash");`,
    );
    this.addSql(
      `create index "listing_media_listing_id_sort_index" on "listing_media" ("listing_id", "sort");`,
    );

    // What the entities cannot express.
    this.addSql(`alter table listings
      add constraint listings_status_check check (status in
        ('draft', 'pending_review', 'rejected', 'live', 'paused', 'expired', 'hidden', 'removed')),
      add constraint listings_purpose_check check (purpose in ('sale', 'rent')),
      add constraint listings_price_check check (price > 0),
      add constraint listings_area_value_check check (area_value > 0),
      add constraint listings_area_normalized_check check (area_normalized > 0),
      add constraint listings_bedrooms_check check (bedrooms between 0 and 20),
      add constraint listings_live_check check (status <> 'live' or (published_at is not null and expires_at is not null))`);
    this.addSql(`create index listings_attributes_index on listings using gin (attributes)`);
    this.addSql(`alter table listing_media
      add constraint listing_media_kind_check check (kind in ('photo', 'floor_plan')),
      add constraint listing_media_bytes_check check (bytes > 0),
      add constraint listing_media_listing_fk foreign key (listing_id) references listings (id)`);
    this.addSql(`alter table listing_activations
      add constraint listing_activations_slot_type_check check (slot_type in ('free', 'plan', 'points')),
      add constraint listing_activations_listing_fk foreign key (listing_id) references listings (id)`);
    this.addSql(`alter table listing_enquiries
      add constraint listing_enquiries_message_check check (length(message) between 1 and 1000),
      add constraint listing_enquiries_listing_fk foreign key (listing_id) references listings (id)`);
    this.addSql(`alter table listing_flags
      add constraint listing_flags_kind_check check (kind in ('duplicate', 'user_report')),
      add constraint listing_flags_status_check check (status in ('open', 'resolved')),
      add constraint listing_flags_listing_fk foreign key (listing_id) references listings (id),
      add constraint listing_flags_duplicate_check check (kind <> 'duplicate' or matched_listing_id is not null)`);
    // One open-or-resolved flag per duplicate pair, so the check can run twice.
    this
      .addSql(`create unique index listing_flags_duplicate_unique on listing_flags (listing_id, matched_listing_id)
      where kind = 'duplicate'`);
    // PHASE 4: delete `listing.activation.free` (and the `free` slot type).
    this.addSql(`insert into settings (key, version, value) values
      ('listing.validityDays', 1, '60'),
      ('listing.activation.free', 1, 'true'),
      ('listing.media.maxBytes', 1, '10485760'),
      ('listing.media.maxPhotos', 1, '20'),
      ('listing.media.maxFloorPlans', 1, '5')`);
  }

  override down(): void | Promise<void> {
    this.addSql(`drop table if exists "listings" cascade;`);
    this.addSql(`drop table if exists "listing_activations" cascade;`);
    this.addSql(`drop table if exists "listing_enquiries" cascade;`);
    this.addSql(`drop table if exists "listing_flags" cascade;`);
    this.addSql(`drop table if exists "listing_media" cascade;`);
  }
}
