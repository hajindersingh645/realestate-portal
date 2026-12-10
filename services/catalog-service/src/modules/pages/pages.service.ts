import { sql, type Em } from '@hanu/service-kit';
import type { Faq } from './seo-page.entity.js';
import type { PageViewType, ResolutionType } from './pages.schemas.js';

/** Lowercase words joined by single dashes; written without nested quantifiers. */
function isSlug(part: string): boolean {
  return (
    /^[a-z0-9-]+$/.test(part) &&
    !part.startsWith('-') &&
    !part.endsWith('-') &&
    !part.includes('--')
  );
}

/** `/flats-for-sale-in-mohali/sector-70` → ['flats-for-sale-in-mohali', 'sector-70']; null if malformed. */
export function splitPath(path: string): [string, string | null] | null {
  const parts = path.replace(/^\/+|\/+$/g, '').split('/');
  if (parts.length > 2 || !parts.every(isSlug)) return null;
  return [parts[0] ?? '', parts[1] ?? null];
}

interface Row {
  categoryId: string;
  kind: 'property' | 'directory';
  urlPrefix: string;
  categoryName: string;
  purpose: string | null;
  propertyKind: string | null;
  accountType: string | null;
  cityId: string;
  cityName: string;
  citySlug: string;
  localityId: string | null;
  localityName: string | null;
  localitySlug: string | null;
  seoId: string | null;
  enabled: boolean | null;
  metaTitle: string | null;
  metaDescription: string | null;
  h1: string | null;
  intro: string | null;
  content: string | null;
  faqs: Faq[] | null;
}

/**
 * The live page at these slugs: an active category whose prefix plus `-` starts the first
 * segment, followed by an active city, and optionally an active locality of that city.
 * A disabled override hides the page. Undefined when nothing matches.
 */
async function findPage(em: Em, first: string, locality: string | null): Promise<Row | undefined> {
  const [row] = await sql<Row>(
    em,
    `select c.id as "categoryId", c.kind, c.url_prefix as "urlPrefix", c.name as "categoryName",
            c.purpose, c.property_kind as "propertyKind", c.account_type as "accountType",
            city.id as "cityId", city.name as "cityName", city.slug as "citySlug",
            loc.id as "localityId", loc.name as "localityName", loc.slug as "localitySlug",
            s.id as "seoId", s.enabled, s.meta_title as "metaTitle",
            s.meta_description as "metaDescription", s.h1, s.intro, s.content, s.faqs
       from categories c
       join locations city
         on city.type = 'city' and city.slug = substr(?, length(c.url_prefix) + 2)
        and city.is_active and city.deleted_at is null
       left join locations loc
         on loc.type = 'locality' and loc.parent_id = city.id and loc.slug = ?
        and loc.is_active and loc.deleted_at is null
       left join seo_pages s
         on s.category_id = c.id and s.location_id = coalesce(loc.id, city.id) and s.deleted_at is null
      where c.is_active and c.deleted_at is null and ? like c.url_prefix || '-%'
        and (?::text is null or loc.id is not null)
      order by length(c.url_prefix) desc
      limit 1`,
    [first, locality, first, locality],
  );
  return row;
}

function toPage(row: Row): PageViewType {
  const base = `/${row.urlPrefix}-${row.citySlug}`;
  return {
    type: 'page',
    path: row.localitySlug === null ? base : `${base}/${row.localitySlug}`,
    category: {
      id: row.categoryId,
      kind: row.kind,
      urlPrefix: row.urlPrefix,
      name: row.categoryName,
      purpose: row.purpose,
      propertyKind: row.propertyKind,
      accountType: row.accountType,
    },
    city: { id: row.cityId, name: row.cityName, slug: row.citySlug },
    locality:
      row.localityId === null || row.localityName === null || row.localitySlug === null
        ? null
        : { id: row.localityId, name: row.localityName, slug: row.localitySlug },
    seo:
      row.seoId === null
        ? null
        : {
            metaTitle: row.metaTitle,
            metaDescription: row.metaDescription,
            h1: row.h1,
            intro: row.intro,
            content: row.content,
            faqs: row.faqs ?? [],
          },
  };
}

/** What the front end renders at `path`, or undefined for a 404. */
export async function resolvePage(em: Em, path: string): Promise<ResolutionType | undefined> {
  const parts = splitPath(path);
  if (parts === null) return undefined;
  const row = await findPage(em, parts[0], parts[1]);
  if (row === undefined || row.enabled === false) return undefined;
  return toPage(row);
}
