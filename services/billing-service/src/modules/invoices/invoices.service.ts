import { Buffer } from 'node:buffer';
import {
  AppError,
  decodeCursor,
  encodeCursor,
  NotFoundError,
  sql,
  type BlobStore,
  type Em,
} from '@hanu/service-kit';
import { renderInvoice, type InvoiceData } from './pdf.js';

export interface InvoiceView {
  id: string;
  number: string;
  /** `invoice` or `credit_note`. */
  kind: string;
  issuedAt: string;
  currency: string;
  total: string;
  purpose: string;
  /** The PDF can be downloaded. */
  ready: boolean;
}

/** Who may see an invoice: the payer, or anyone buying for the account. `null` is staff. */
export type Owner = { userId: string; accountId?: string } | null;

const PAGE = 50;
const OWNED = `(?::uuid is null or o.user_id = ?::uuid or o.account_id = ?::uuid)`;
const owned = (owner: Owner) => [
  owner?.userId ?? null,
  owner?.userId ?? null,
  owner?.accountId ?? null,
];

export async function listInvoices(
  em: Em,
  owner: Owner,
  cursor: string | undefined,
): Promise<{ data: InvoiceView[]; nextCursor: string | null }> {
  const [at, lastId] = cursor === undefined ? [null, null] : decodeCursor(cursor);
  const rows = await sql<InvoiceView>(
    em,
    `select i.id, i.number, i.kind, i.currency, i.total_amount::text as total, o.purpose,
            i.pdf_blob is not null as ready,
            to_char(i.issued_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "issuedAt"
       from invoices i join orders o on o.id = i.order_id
      where ${OWNED} and (?::timestamptz is null or (i.issued_at, i.id) < (?::timestamptz, ?::uuid))
      order by i.issued_at desc, i.id desc limit ${String(PAGE + 1)}`,
    [...owned(owner), at, at, lastId],
  );
  const data = rows.slice(0, PAGE);
  const last = data.at(-1);
  const nextCursor =
    rows.length > PAGE && last !== undefined ? encodeCursor(last.issuedAt, last.id) : null;
  return { data, nextCursor };
}

export async function getInvoiceFile(
  em: Em,
  blob: BlobStore,
  owner: Owner,
  id: string,
): Promise<{ number: string; bytes: Buffer }> {
  const [row] = await sql<{ number: string; pdfBlob: string | null }>(
    em,
    `select i.number, i.pdf_blob as "pdfBlob" from invoices i join orders o on o.id = i.order_id
      where i.id = ? and ${OWNED}`,
    [id, ...owned(owner)],
  );
  if (row === undefined) throw new NotFoundError('Invoice not found');
  if (row.pdfBlob === null) {
    throw new AppError('INVOICE_NOT_READY', 'The invoice is being prepared', 409);
  }
  // An invoice is a few kilobytes, so it is read whole.
  const chunks: Buffer[] = [];
  for await (const chunk of await blob.read(row.pdfBlob)) chunks.push(Buffer.from(chunk as Buffer));
  return { number: row.number, bytes: Buffer.concat(chunks) };
}

/** Safe to run twice: the same name is written, and the row is set only once. */
export async function storeInvoicePdf(
  em: Em,
  blob: BlobStore,
  timeZone: string,
  id: string,
): Promise<void> {
  const [row] = await sql<InvoiceData & { issuedAt: string }>(
    em,
    `select number, kind, (select r.number from invoices r where r.id = i.ref_invoice_id) as against,
            issued_at as "issuedAt", currency, seller, customer, lines, tax,
            total_amount::text as total
       from invoices i where id = ? and pdf_blob is null`,
    [id],
  );
  if (row === undefined) return;
  const pdf = await renderInvoice({ ...row, issuedAt: new Date(row.issuedAt) }, timeZone);
  const name = `invoices/${id}.pdf`;
  await blob.put(name, pdf, 'application/pdf');
  await sql(em, 'update invoices set pdf_blob = ? where id = ? and pdf_blob is null', [name, id]);
}

/** For events that never arrived or ended in the dead-letter queue. */
export async function renderMissingInvoices(
  em: Em,
  blob: BlobStore,
  timeZone: string,
  onError: (error: unknown) => void,
): Promise<void> {
  const rows = await sql<{ id: string }>(
    em,
    `select id from invoices where pdf_blob is null and issued_at < now() - interval '5 minutes'
      order by issued_at limit 50`,
  );
  for (const { id } of rows) {
    try {
      await storeInvoicePdf(em, blob, timeZone, id);
    } catch (error) {
      onError(error);
    }
  }
}
