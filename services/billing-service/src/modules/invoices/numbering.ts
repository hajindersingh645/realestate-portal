import { sql, type Em } from '@hanu/service-kit';

/** India's April–March year, `26-27`, as it is on the date in the platform's timezone. */
export function financialYear(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(at);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const start = part('month') >= 4 ? part('year') : part('year') - 1;
  const two = (year: number) => String(year % 100).padStart(2, '0');
  return `${two(start)}-${two(start + 1)}`;
}

/** CGST and SGST inside the seller's state, IGST elsewhere. Whole paise; the parts add up. */
export function splitGst(
  tax: bigint,
  withinState: boolean,
): { cgst: string; sgst: string } | { igst: string } {
  if (!withinState) return { igst: String(tax) };
  const half = tax / 2n;
  return { cgst: String(half), sgst: String(tax - half) };
}

/**
 * The next number of a series. The counter row stays locked until the caller's transaction
 * ends, so numbers are issued in turn and a rollback leaves no gap.
 */
export async function nextNumber(tx: Em, prefix: string, year: string): Promise<string> {
  const [row] = await sql<{ n: number }>(
    tx,
    `insert into invoice_counters (series, financial_year, last_number) values (?, ?, 1)
     on conflict (series, financial_year)
     do update set last_number = invoice_counters.last_number + 1
     returning last_number as n`,
    [prefix, year],
  );
  if (row === undefined) throw new Error('invoice counter returned no number');
  return `${prefix}/${year}/${String(row.n).padStart(6, '0')}`;
}
