import {
  NotFoundError,
  sql,
  ValidationError,
  withDbErrors,
  type Actor,
  type Em,
} from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { emitReferenceChanged } from '../../reference-changed.js';
import { sanitizeContent } from './sanitize.js';
import type { SaveSeoPageInput, SeoPageAdminViewType } from './seo.schemas.js';

const MAX_CONTENT = 20_000;

/** One override with its current path; `l` is the location, `city` its parent when a locality. */
const SELECT = `select s.id, s.category_id as "categoryId", s.location_id as "locationId",
       '/' || c.url_prefix || '-' || coalesce(city.slug, l.slug)
         || case when l.type = 'locality' then '/' || l.slug else '' end as path,
       s.enabled, s.meta_title as "metaTitle", s.meta_description as "metaDescription", s.h1,
       s.intro, s.content, s.faqs, s.updated_at as "updatedAt"
  from seo_pages s
  join categories c on c.id = s.category_id
  join locations l on l.id = s.location_id
  left join locations city on l.type = 'locality' and city.id = l.parent_id`;

/** The raw driver returns timestamps as strings. */
type Row = Omit<SeoPageAdminViewType, 'updatedAt'> & { updatedAt: string | Date };

const toView = (row: Row): SeoPageAdminViewType => ({
  ...row,
  updatedAt: new Date(row.updatedAt).toISOString(),
});

const blankToNull = (value: string | null): string | null => {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};

async function findOne(em: Em, id: string): Promise<SeoPageAdminViewType | undefined> {
  const [row] = await sql<Row>(em, `${SELECT} where s.id = ? and s.deleted_at is null`, [id]);
  return row === undefined ? undefined : toView(row);
}

export async function listSeoPages(
  em: Em,
  filter: { categoryId?: string; cityId?: string },
): Promise<SeoPageAdminViewType[]> {
  const rows = await sql<Row>(
    em,
    `${SELECT}
      where s.deleted_at is null
        and (?::uuid is null or s.category_id = ?)
        and (?::uuid is null or l.id = ? or l.parent_id = ?)
      order by path`,
    [
      filter.categoryId ?? null,
      filter.categoryId ?? null,
      filter.cityId ?? null,
      filter.cityId ?? null,
      filter.cityId ?? null,
    ],
  );
  return rows.map(toView);
}

/**
 * Creates or replaces the override for one page. Content is sanitised first. The page must be
 * a live category with a live city or locality, checked by the insert itself.
 */
export async function saveSeoPage(
  em: Em,
  input: SaveSeoPageInput,
  actor: Actor,
): Promise<SeoPageAdminViewType> {
  const content = input.content === null ? null : sanitizeContent(input.content);
  if (content !== null && content.length > MAX_CONTENT) {
    throw new ValidationError(`body/content must be at most ${String(MAX_CONTENT)} characters`);
  }
  return await withDbErrors(() =>
    em.transactional(async (tx) => {
      const [before] = await sql<Row>(
        tx,
        `${SELECT} where s.category_id = ? and s.location_id = ? and s.deleted_at is null`,
        [input.categoryId, input.locationId],
      );
      const [saved] = await sql<{ id: string }>(
        tx,
        `insert into seo_pages
           (id, category_id, location_id, enabled, meta_title, meta_description, h1, intro, content,
            faqs, updated_by, created_at, updated_at)
         select ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, now(), now()
          where exists (select 1 from categories where id = ? and deleted_at is null)
            and exists (select 1 from locations
                         where id = ? and type in ('city', 'locality') and deleted_at is null)
         on conflict (category_id, location_id) where deleted_at is null do update set
           enabled = excluded.enabled, meta_title = excluded.meta_title,
           meta_description = excluded.meta_description, h1 = excluded.h1,
           intro = excluded.intro, content = excluded.content, faqs = excluded.faqs,
           updated_by = excluded.updated_by, updated_at = now()
         returning id`,
        [
          randomUUID(),
          input.categoryId,
          input.locationId,
          input.enabled,
          blankToNull(input.metaTitle),
          blankToNull(input.metaDescription),
          blankToNull(input.h1),
          blankToNull(input.intro),
          content,
          JSON.stringify(input.faqs),
          actor.userId,
          input.categoryId,
          input.locationId,
        ],
      );
      if (saved === undefined) {
        throw new ValidationError('The category or the city or locality does not exist');
      }
      const after = await findOne(tx, saved.id);
      if (after === undefined) throw new NotFoundError('Page override not found');
      await emitReferenceChanged(tx, actor, 'seo_page', saved.id, {
        action: before === undefined ? 'created' : 'updated',
        before: before === undefined ? undefined : toView(before),
        after,
      });
      return after;
    }),
  );
}

/** Removes the override; the page falls back to the front end's template. */
export async function deleteSeoPage(em: Em, id: string, actor: Actor): Promise<void> {
  await em.transactional(async (tx) => {
    const before = await findOne(tx, id);
    if (before === undefined) throw new NotFoundError('Page override not found');
    await sql(tx, 'update seo_pages set deleted_at = now(), updated_at = now() where id = ?', [id]);
    await emitReferenceChanged(tx, actor, 'seo_page', id, { action: 'deleted', before });
  });
}
