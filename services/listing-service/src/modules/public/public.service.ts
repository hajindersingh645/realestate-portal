import {
  countUpTo,
  decodeCursor,
  encodeCursor,
  internalGet,
  NotFoundError,
  pgArray,
  sql,
  type BlobStore,
  type Em,
} from '@hanu/service-kit';
import { entitlements } from '../billing/index.js';

const PAGE = 50;
const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
const at = (col: string) => `to_char(l.${col} at time zone 'UTC', ${ISO})`;

/** What anyone may see. No phone, email, user id or account id: seller details come from identity. */
const CARD = `l.id, l.slug, l.title, l.purpose, l.property_type_id as "propertyTypeId",
  l.city_id as "cityId", l.locality_id as "localityId", l.price::text as price,
  l.price_negotiable as "priceNegotiable", l.bedrooms, trim_scale(l.area_value)::text as "areaValue",
  l.area_unit as "areaUnit", trim_scale(l.area_normalized)::text as "areaNormalized",
  case when l.account_id is null then 'owner' else 'account' end as "sellerKind",
  ${at('published_at')} as "publishedAt",
  (select m.public_blob_name from listing_media m
    where m.listing_id = l.id and m.kind = 'photo' and m.public_blob_name is not null
    order by m.sort limit 1) as cover`;

export interface PublicFilter {
  cityId?: string;
  localityId?: string;
  propertyTypeId?: string;
  /** Comma-separated: any of these types (a location page's property kind). */
  propertyTypeIds?: string;
  purpose?: string;
  priceMin?: string;
  priceMax?: string;
  bedrooms?: number;
  areaMin?: number;
  areaMax?: number;
  sellerKind?: 'account' | 'owner';
  cursor?: string;
}

interface CardRow {
  id: string;
  slug: string;
  title: string;
  purpose: string;
  propertyTypeId: string;
  cityId: string;
  localityId: string | null;
  price: string;
  priceNegotiable: boolean;
  bedrooms: number | null;
  areaValue: string;
  areaUnit: string;
  areaNormalized: string;
  sellerKind: 'account' | 'owner';
  publishedAt: string;
  cover: string | null;
}

export type PublicCard = Omit<CardRow, 'cover'> & { coverUrl: string | null };

const LIVE = `l.status = 'live' and l.deleted_at is null and l.expires_at > now()`;

/** The public filters, shared by the list and the count so the two always agree. */
function where(f: PublicFilter): [string, unknown[]] {
  const v = <T>(x: T | undefined): T | null => x ?? null;
  return [
    `from listings l
      where ${LIVE}
        and (?::uuid is null or l.city_id = ?::uuid)
        and (?::uuid is null or l.locality_id = ?::uuid)
        and (?::uuid is null or l.property_type_id = ?::uuid)
        and (?::text is null or l.purpose = ?)
        and (?::bigint is null or l.price >= ?::bigint)
        and (?::bigint is null or l.price <= ?::bigint)
        and (?::int is null or l.bedrooms = ?::int)
        and (?::numeric is null or l.area_normalized >= ?::numeric)
        and (?::numeric is null or l.area_normalized <= ?::numeric)
        and (?::text is null or (l.account_id is null) = (? = 'owner'))
        and (?::uuid[] is null or l.property_type_id = any(?::uuid[]))`,
    [
      ...[f.cityId, f.localityId, f.propertyTypeId, f.purpose, f.priceMin, f.priceMax]
        .map(v)
        .flatMap((x) => [x, x]),
      ...[f.bedrooms, f.areaMin, f.areaMax, f.sellerKind].map(v).flatMap((x) => [x, x]),
      pgArray(f.propertyTypeIds),
      pgArray(f.propertyTypeIds),
    ],
  ];
}

export async function countPublicListings(
  em: Em,
  f: PublicFilter,
): Promise<{ count: number; more: boolean }> {
  const [fromWhere, params] = where(f);
  return await countUpTo(em, fromWhere, params);
}

export async function listPublicListings(
  em: Em,
  blob: BlobStore,
  f: PublicFilter,
): Promise<{ data: PublicCard[]; nextCursor: string | null }> {
  const [after, lastId] = f.cursor === undefined ? [null, null] : decodeCursor(f.cursor);
  const [fromWhere, params] = where(f);
  const rows = await sql<CardRow>(
    em,
    `select ${CARD} ${fromWhere}
        and (?::timestamptz is null or (l.published_at, l.id) < (?::timestamptz, ?::uuid))
      order by l.published_at desc, l.id desc limit ${String(PAGE + 1)}`,
    [...params, after, after, lastId],
  );
  const data = rows.slice(0, PAGE).map(({ cover, ...card }) => ({
    ...card,
    coverUrl: cover === null ? null : blob.publicUrl(cover),
  }));
  const last = data.at(-1);
  return {
    data,
    nextCursor:
      rows.length > PAGE && last !== undefined ? encodeCursor(last.publishedAt, last.id) : null,
  };
}

export interface PublicListing extends PublicCard {
  description: string;
  projectName: string | null;
  address: string | null;
  attributes: Record<string, unknown>;
  amenities: string[];
  projectLicenseNumber: string | null;
  expiresAt: string;
  photos: { url: string; kind: string }[];
  /** `slug` and `displayName` are null for owners, and when identity cannot be reached. */
  seller: { kind: 'account' | 'owner'; slug: string | null; displayName: string | null };
  /** False hides the enquiry form: the seller's plan lapsed, or billing cannot be asked. */
  enquiries: boolean;
}

export async function getPublicListing(
  em: Em,
  blob: BlobStore,
  identityUrl: string,
  billingUrl: string,
  slug: string,
): Promise<PublicListing> {
  const [row] = await sql<
    CardRow &
      Omit<PublicListing, keyof PublicCard | 'photos' | 'seller' | 'enquiries'> & {
        accountId: string | null;
      }
  >(
    em,
    `select ${CARD}, l.description, l.project_name as "projectName", l.address, l.attributes,
            l.amenities, l.project_license_number as "projectLicenseNumber",
            ${at('expires_at')} as "expiresAt", l.account_id as "accountId"
       from listings l where l.slug = ? and ${LIVE}`,
    [slug],
  );
  if (row === undefined) throw new NotFoundError('Listing not found');
  const media = await sql<{ name: string; kind: string }>(
    em,
    `select public_blob_name as name, kind from listing_media
      where listing_id = ? and public_blob_name is not null order by kind, sort`,
    [row.id],
  );
  const { cover, accountId, ...rest } = row;
  return {
    ...rest,
    coverUrl: cover === null ? null : blob.publicUrl(cover),
    photos: media.map((m) => ({ url: blob.publicUrl(m.name), kind: m.kind })),
    seller: await sellerOf(identityUrl, accountId),
    enquiries: accountId === null || (await takesEnquiries(billingUrl, accountId)),
  };
}

async function takesEnquiries(billingUrl: string, accountId: string): Promise<boolean> {
  try {
    return (await entitlements(billingUrl, accountId)).subscribed;
  } catch {
    return false;
  }
}

async function sellerOf(
  identityUrl: string,
  accountId: string | null,
): Promise<PublicListing['seller']> {
  if (accountId === null) return { kind: 'owner', slug: null, displayName: null };
  try {
    const { data } = await internalGet<{ data: { slug: string; displayName: string }[] }>(
      identityUrl,
      `/internal/accounts?ids=${accountId}`,
    );
    const account = data[0];
    return {
      kind: 'account',
      slug: account?.slug ?? null,
      displayName: account?.displayName ?? null,
    };
  } catch {
    return { kind: 'account', slug: null, displayName: null };
  }
}
