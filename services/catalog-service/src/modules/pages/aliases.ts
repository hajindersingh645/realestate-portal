import { sql, type Em } from '@hanu/service-kit';

export interface Rename {
  entityType: 'location' | 'category';
  entityId: string;
  /** The parent city for a locality; null for a city or a category. */
  scopeId: string | null;
  oldSlug: string;
  newSlug: string;
}

/**
 * SQL condition: `?` (a slug) is not an old slug of another entity in this scope. Params:
 * entityType, scopeId, slug, entityId. An old slug stays reserved, so an old URL never starts
 * pointing at a different place.
 */
export const NOT_RESERVED = `not exists (
  select 1 from slug_aliases a
   where a.entity_type = ? and a.scope_id is not distinct from ?::uuid and a.old_slug = ?
     and a.entity_id <> ?::uuid and a.deleted_at is null)`;

/** Call in the rename's transaction: the old slug now redirects; taking an old slug back frees it. */
export async function recordRename(tx: Em, rename: Rename): Promise<void> {
  if (rename.oldSlug === rename.newSlug) return;
  await sql(
    tx,
    `update slug_aliases set deleted_at = now()
      where entity_type = ? and entity_id = ? and old_slug = ? and deleted_at is null`,
    [rename.entityType, rename.entityId, rename.newSlug],
  );
  await sql(
    tx,
    `insert into slug_aliases (id, entity_type, entity_id, scope_id, old_slug, created_at)
     values (gen_random_uuid(), ?, ?, ?, ?, now())`,
    [rename.entityType, rename.entityId, rename.scopeId, rename.oldSlug],
  );
}

/**
 * The current category prefix and city slug for a first segment written with current or old
 * slugs. Old slugs count only for live, active rows.
 */
export async function currentPrefixAndCity(
  em: Em,
  first: string,
): Promise<{ prefix: string; citySlug: string; cityId: string } | undefined> {
  const [row] = await sql<{ prefix: string; citySlug: string; cityId: string }>(
    em,
    `with cats as (
       select c.url_prefix as cur, c.url_prefix as used from categories c
        where c.is_active and c.deleted_at is null
       union all
       select c.url_prefix, a.old_slug from slug_aliases a join categories c on c.id = a.entity_id
        where a.entity_type = 'category' and a.deleted_at is null and c.is_active and c.deleted_at is null
     ), cities as (
       select l.id, l.slug as cur, l.slug as used from locations l
        where l.type = 'city' and l.is_active and l.deleted_at is null
       union all
       select l.id, l.slug, a.old_slug from slug_aliases a join locations l on l.id = a.entity_id
        where a.entity_type = 'location' and a.scope_id is null and a.deleted_at is null
          and l.type = 'city' and l.is_active and l.deleted_at is null
     )
     select cats.cur as prefix, cities.cur as "citySlug", cities.id as "cityId"
       from cats join cities on cats.used || '-' || cities.used = ?
      order by length(cats.used) desc
      limit 1`,
    [first],
  );
  return row;
}

/** The current slug of a locality of this city, given its current or old slug. */
export async function currentLocalitySlug(
  em: Em,
  cityId: string,
  slug: string,
): Promise<string | undefined> {
  const [row] = await sql<{ slug: string }>(
    em,
    `select l.slug from locations l
      where l.type = 'locality' and l.parent_id = ? and l.is_active and l.deleted_at is null
        and (l.slug = ? or exists (
          select 1 from slug_aliases a
           where a.entity_type = 'location' and a.entity_id = l.id and a.scope_id = ?
             and a.old_slug = ? and a.deleted_at is null))
      order by (l.slug = ?) desc
      limit 1`,
    [cityId, slug, cityId, slug, slug],
  );
  return row?.slug;
}
