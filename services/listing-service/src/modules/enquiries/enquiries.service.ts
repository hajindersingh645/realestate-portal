import {
  decodeCursor,
  encodeCursor,
  internalGet,
  NotFoundError,
  sql,
  uuidv7,
  type Em,
} from '@hanu/service-kit';
import type { Seller } from '../listings/index.js';

const PAGE = 50;
const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;

export interface Enquiry {
  id: string;
  listingId: string;
  message: string;
  createdAt: string;
}

/**
 * A signed-in buyer writes to the seller of a live listing. One a day per buyer and listing: the
 * unique key decides, and a repeat returns the day's row. No contact check: buyers may share their
 * own number. PHASE 4: the seller's subscription check returns here (§8.3).
 */
export async function sendEnquiry(
  em: Em,
  userId: string,
  listingId: string,
  message: string,
  timezone: string,
): Promise<Enquiry> {
  const cols = `id, listing_id as "listingId", message,
    to_char(created_at at time zone 'UTC', ${ISO}) as "createdAt"`;
  const [created] = await sql<Enquiry>(
    em,
    `insert into listing_enquiries (id, listing_id, user_id, message, created_on, created_at)
     select ?, l.id, ?, ?, (now() at time zone ?)::date, now() from listings l
      where l.id = ? and l.status = 'live' and l.deleted_at is null and l.expires_at > now()
     on conflict (listing_id, user_id, created_on) do nothing
     returning ${cols}`,
    [uuidv7(), userId, message.trim(), timezone, listingId],
  );
  if (created !== undefined) return created;
  const [today] = await sql<Enquiry>(
    em,
    `select ${cols} from listing_enquiries
      where listing_id = ? and user_id = ? and created_on = (now() at time zone ?)::date`,
    [listingId, userId, timezone],
  );
  if (today === undefined) throw new NotFoundError('Listing not found');
  return today;
}

export interface SellerEnquiry extends Enquiry {
  listingTitle: string;
  buyerName: string | null;
  buyerPhone: string | null;
}

/** Enquiries on the seller's own listings, newest first. Names and phones are asked from identity. */
export async function listMyEnquiries(
  em: Em,
  identityUrl: string,
  seller: Seller,
  cursor: string | undefined,
): Promise<{ data: SellerEnquiry[]; nextCursor: string | null; contactsUnavailable: boolean }> {
  const [where, owned] =
    seller.accountId === undefined
      ? ['l.account_id is null and l.created_by = ?', seller.userId]
      : ['l.account_id = ?', seller.accountId];
  const [after, lastId] = cursor === undefined ? [null, null] : decodeCursor(cursor);
  const rows = await sql<Enquiry & { listingTitle: string; userId: string }>(
    em,
    `select e.id, e.listing_id as "listingId", e.message, l.title as "listingTitle",
            e.user_id as "userId", to_char(e.created_at at time zone 'UTC', ${ISO}) as "createdAt"
       from listing_enquiries e join listings l on l.id = e.listing_id
      where ${where} and l.deleted_at is null
        and (?::timestamptz is null or (e.created_at, e.id) < (?::timestamptz, ?::uuid))
      order by e.created_at desc, e.id desc limit ${String(PAGE + 1)}`,
    [owned, after, after, lastId],
  );
  const page = rows.slice(0, PAGE);
  const last = page.at(-1);
  const nextCursor =
    rows.length > PAGE && last !== undefined ? encodeCursor(last.createdAt, last.id) : null;
  let contacts = new Map<string, { name: string; phone: string }>();
  let contactsUnavailable = false;
  if (page.length > 0) {
    try {
      const ids = [...new Set(page.map((r) => r.userId))].join(',');
      const { data } = await internalGet<{ data: { id: string; name: string; phone: string }[] }>(
        identityUrl,
        `/internal/users?ids=${ids}`,
      );
      contacts = new Map(data.map((u) => [u.id, u]));
    } catch {
      contactsUnavailable = true;
    }
  }
  return {
    data: page.map(({ userId, ...r }) => ({
      ...r,
      buyerName: contacts.get(userId)?.name ?? null,
      buyerPhone: contacts.get(userId)?.phone ?? null,
    })),
    nextCursor,
    contactsUnavailable,
  };
}
