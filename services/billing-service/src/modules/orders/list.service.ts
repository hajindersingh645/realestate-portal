import { decodeCursor, encodeCursor, sql, type Em } from '@hanu/service-kit';

const PAGE = 50;

export interface StaffOrder {
  id: string;
  createdAt: string;
  status: string;
  item: string;
  buyerName: string;
  total: string;
  currency: string;
  accountId: string | null;
}

/** Every order, newest first, for staff looking into a payment. */
export async function listOrders(
  em: Em,
  cursor: string | undefined,
): Promise<{ data: StaffOrder[]; nextCursor: string | null }> {
  const [at, lastId] = cursor === undefined ? [null, null] : decodeCursor(cursor);
  const rows = await sql<StaffOrder>(
    em,
    `select id, status, item->>'name' as item, billing_details->>'name' as "buyerName",
            total_amount::text as total, currency, account_id as "accountId",
            to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "createdAt"
       from orders
      where (?::timestamptz is null or (created_at, id) < (?::timestamptz, ?::uuid))
      order by created_at desc, id desc limit ${String(PAGE + 1)}`,
    [at, at, lastId],
  );
  const data = rows.slice(0, PAGE);
  const last = data.at(-1);
  const nextCursor =
    rows.length > PAGE && last !== undefined ? encodeCursor(last.createdAt, last.id) : null;
  return { data, nextCursor };
}
