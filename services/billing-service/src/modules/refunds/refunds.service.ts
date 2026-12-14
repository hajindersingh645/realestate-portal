import { EXCHANGES, ROUTING_KEYS, type InvoiceIssuedPayload } from '@hanu/contracts';
import {
  AppError,
  audit,
  ConflictError,
  NotFoundError,
  outboxAdd,
  sql,
  UpstreamError,
  uuidv7,
  ValidationError,
  type Actor,
  type Em,
} from '@hanu/service-kit';
import type { RazorpayKeys } from '../../load-config.js';
import {
  createRefund,
  fetchPaymentRefunds,
  GatewayRefusedError,
  type GatewayRefund,
} from '../../razorpay.js';
import { financialYear, nextNumber, splitGst } from '../invoices/numbering.js';

const SYSTEM: Actor = { service: 'billing-service', userId: null, ip: null };

export interface RefundsConfig {
  razorpay?: RazorpayKeys;
  timezone: string;
}

export interface RefundView {
  id: string;
  amount: string;
  reason: string;
  status: string;
  createdAt: string;
  processedAt: string | null;
}

function keysOf(config: RefundsConfig): RazorpayKeys {
  if (config.razorpay === undefined) {
    throw new AppError('PAYMENTS_UNAVAILABLE', 'Payments are not set up', 503);
  }
  return config.razorpay;
}

export async function listRefunds(em: Em, orderId: string): Promise<RefundView[]> {
  const rows = await sql<RefundView & { createdAt: string; processedAt: string | null }>(
    em,
    `select id, amount::text as amount, reason, status, created_at as "createdAt",
            processed_at as "processedAt"
       from refunds where order_id = ? order by created_at, id`,
    [orderId],
  );
  return rows.map((r) => ({
    ...r,
    createdAt: new Date(r.createdAt).toISOString(),
    processedAt: r.processedAt === null ? null : new Date(r.processedAt).toISOString(),
  }));
}

/**
 * Staff give money back (plan ruling 7). The row is written first, under the order's lock, and
 * only if it fits in what is left: the sum of refunds that have not failed never passes the
 * amount paid. The gateway is asked after the commit; a lost answer is found by reconciliation.
 */
export async function requestRefund(
  em: Em,
  config: RefundsConfig,
  actor: Actor,
  orderId: string,
  input: { amount: string; reason: string },
): Promise<RefundView[]> {
  const keys = keysOf(config);
  const amount = BigInt(input.amount);
  if (amount <= 0n) throw new ValidationError('body/amount Give an amount above zero');
  const id = uuidv7();
  const paymentId = await em.transactional(async (tx) => {
    // Not only paid orders: a second payment for the same requirement fee is captured on an
    // order that never becomes paid, and is refunded here (plan ruling 10).
    const [order] = await sql<{ captured: boolean }>(
      tx,
      `select exists (select 1 from payments p where p.order_id = o.id and p.status = 'captured')
              as captured
         from orders o where o.id = ? for update`,
      [orderId],
    );
    if (order === undefined) throw new NotFoundError('Order not found');
    if (!order.captured) throw new ConflictError('This order has no payment to refund');
    const [added] = await sql<{ gatewayPaymentId: string }>(
      tx,
      `insert into refunds (id, order_id, payment_id, amount, reason, status, requested_by)
       select ?, o.id, p.id, ?, ?, 'pending', ? from orders o
         join lateral (select id, gateway_payment_id from payments
                        where order_id = o.id and status = 'captured'
                        order by created_at limit 1) p on true
        where o.id = ? and ?::bigint <= o.total_amount - (
                select coalesce(sum(amount), 0) from refunds r
                 where r.order_id = o.id and r.status <> 'failed')
       returning (select gateway_payment_id from payments where id = payment_id)
         as "gatewayPaymentId"`,
      [id, amount, input.reason.trim(), actor.userId, orderId, amount],
    );
    if (added === undefined) throw new ConflictError('That is more than is left to refund');
    await audit(tx, EXCHANGES.billing, actor, {
      action: 'refund.requested',
      targetType: 'order',
      targetId: orderId,
      diff: { after: { refundId: id, amount: String(amount), reason: input.reason } },
    });
    return added.gatewayPaymentId;
  });
  await send(em, config, keys, id, paymentId, amount);
  return await listRefunds(em, orderId);
}

async function send(
  em: Em,
  config: RefundsConfig,
  keys: RazorpayKeys,
  id: string,
  gatewayPaymentId: string,
  amount: bigint,
): Promise<void> {
  try {
    const refund = await createRefund(keys, gatewayPaymentId, {
      amount: Number(amount),
      receipt: id,
    });
    await settleRefund(em, config.timezone, refund);
  } catch (error) {
    if (error instanceof GatewayRefusedError) {
      await failRefund(em, id);
      return;
    }
    // No answer: reconciliation asks the gateway whether it exists before sending again.
    if (!(error instanceof UpstreamError)) throw error;
  }
}

/** The gateway said no: the amount is free to refund again, and staff see why in the audit log. */
async function failRefund(em: Em, id: string): Promise<void> {
  await em.transactional(async (tx) => {
    const [row] = await sql<{ orderId: string }>(
      tx,
      `update refunds set status = 'failed' where id = ? and status = 'pending'
       returning order_id as "orderId"`,
      [id],
    );
    if (row === undefined) return;
    await audit(tx, EXCHANGES.billing, SYSTEM, {
      action: 'refund.failed',
      targetType: 'order',
      targetId: row.orderId,
      diff: { after: { refundId: id, cause: 'refused by the gateway' } },
    });
  });
}

/**
 * Applies what the gateway says about one of our refunds (answer, webhook or reconciliation).
 * Only a `pending` refund moves, under its row lock, so repeats and late deliveries do nothing.
 * Effects happen on `processed` only (plan ruling 9).
 */
export async function settleRefund(em: Em, timeZone: string, refund: GatewayRefund): Promise<void> {
  if (refund.receipt === undefined || refund.receipt === null) return;
  const id = refund.receipt;
  await em.transactional(async (tx) => {
    const [row] = await sql<{ orderId: string; amount: string }>(
      tx,
      `select order_id as "orderId", amount::text as amount from refunds
        where id::text = ? and status = 'pending' for update`,
      [id],
    );
    if (row === undefined) return;
    if (refund.status === 'processed') {
      await sql(
        tx,
        `update refunds set status = 'processed', processed_at = now(), gateway_refund_id = ?
          where id = ?`,
        [refund.id, id],
      );
      await issueCreditNote(tx, id, timeZone);
      await takeBack(tx, row.orderId, BigInt(row.amount));
    } else if (refund.status === 'failed') {
      await sql(tx, `update refunds set status = 'failed', gateway_refund_id = ? where id = ?`, [
        refund.id,
        id,
      ]);
      await audit(tx, EXCHANGES.billing, SYSTEM, {
        action: 'refund.failed',
        targetType: 'order',
        targetId: row.orderId,
        diff: { after: { refundId: id, gatewayRefundId: refund.id } },
      });
    } else {
      await sql(tx, 'update refunds set gateway_refund_id = ? where id = ?', [refund.id, id]);
    }
  });
}

/** A fully refunded plan ends now; a refunded pack loses its share of unspent points. */
async function takeBack(tx: Em, orderId: string, amount: bigint): Promise<void> {
  const [order] = await sql<{ purpose: string; total: string; refunded: string }>(
    tx,
    `select o.purpose, o.total_amount::text as total,
            (select coalesce(sum(amount), 0) from refunds r
              where r.order_id = o.id and r.status = 'processed')::text as refunded
       from orders o where o.id = ?`,
    [orderId],
  );
  if (order === undefined) return;
  if (order.purpose === 'subscription' && order.refunded === order.total) {
    await sql(
      tx,
      `update subscriptions set status = 'cancelled', auto_renew = false,
              period_end = case when period_start < now() and period_end > now() then now()
                                else period_end end
        where order_id = ?`,
      [orderId],
    );
  }
  if (order.purpose === 'point_pack') {
    const [lot] = await sql<{ id: string; accountId: string; taken: number }>(
      tx,
      `update point_lots l set points_remaining = l.points_remaining - t.take
         from (select id, least(points_remaining,
                      (points_total::bigint * ?::bigint / ?::bigint)::int) as take
                 from point_lots where order_id = ? for update) t
        where l.id = t.id and t.take > 0
        returning l.id, l.account_id as "accountId", t.take as taken`,
      [amount, BigInt(order.total), orderId],
    );
    if (lot !== undefined) {
      await sql(
        tx,
        `insert into point_ledger (id, account_id, lot_id, delta, reason)
         values (?, ?, ?, ?, 'refund_clawback')`,
        [uuidv7(), lot.accountId, lot.id, -lot.taken],
      );
    }
  }
}

interface Original {
  id: string;
  orderId: string;
  userId: string;
  currency: string;
  seller: { invoicePrefix: string; sac: string };
  customer: unknown;
  lines: { description: string }[];
  tax: { ratePercent: number; cgst?: string; sgst?: string; igst?: string };
  total: string;
  amount: string;
}

/**
 * The credit note for a processed refund: the original invoice's seller and customer, tax in the
 * same proportion and split, numbered in its own series `<prefix>C/26-27/000001` (16 characters).
 */
async function issueCreditNote(tx: Em, refundId: string, timeZone: string): Promise<void> {
  const [original] = await sql<Original>(
    tx,
    `select i.id, o.id as "orderId", o.user_id as "userId", i.currency, i.seller, i.customer, i.lines, i.tax,
            i.total_amount::text as total, r.amount::text as amount
       from refunds r join orders o on o.id = r.order_id
       join invoices i on i.order_id = o.id and i.kind = 'invoice'
      where r.id = ?`,
    [refundId],
  );
  // An order that was never paid (a second payment, ruling 10) had no invoice to correct.
  if (original === undefined) return;
  const amount = BigInt(original.amount);
  const paidTax = [original.tax.cgst, original.tax.sgst, original.tax.igst].reduce(
    (sum, part) => sum + BigInt(part ?? 0),
    0n,
  );
  const tax = (amount * paidTax) / BigInt(original.total);
  const net = amount - tax;
  const id = uuidv7();
  const number = await nextNumber(
    tx,
    `${original.seller.invoicePrefix}C`,
    financialYear(new Date(), timeZone),
  );
  await sql(
    tx,
    `insert into invoices (id, kind, order_id, refund_id, ref_invoice_id, number, currency, seller,
                           customer, lines, tax, total_amount)
     select ?, 'credit_note', order_id, id, ?, ?, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb, ?
       from refunds where id = ?`,
    [
      id,
      original.id,
      number,
      original.currency,
      JSON.stringify(original.seller),
      JSON.stringify(original.customer),
      JSON.stringify([
        {
          description: `Refund: ${original.lines[0]?.description ?? ''}`,
          sac: original.seller.sac,
          amount: String(net),
        },
      ]),
      JSON.stringify({
        ratePercent: original.tax.ratePercent,
        taxable: String(net),
        ...splitGst(tax, original.tax.igst === undefined),
      }),
      String(amount),
      refundId,
    ],
  );
  const event: InvoiceIssuedPayload = {
    invoiceId: id,
    orderId: original.orderId,
    userId: original.userId,
  };
  await outboxAdd(tx, {
    exchange: EXCHANGES.billing,
    routingKey: ROUTING_KEYS.invoiceIssued,
    producer: SYSTEM.service,
    payload: event,
  });
}

/**
 * Every 5 minutes: refunds still pending after 5 minutes. The gateway is asked first; a refund
 * it has never seen is sent again with the same receipt.
 */
export async function reconcileRefunds(
  em: Em,
  config: RefundsConfig,
  onError: (error: unknown) => void,
): Promise<void> {
  const keys = config.razorpay;
  if (keys === undefined) return;
  const pending = await sql<{ id: string; gatewayPaymentId: string; amount: string }>(
    em,
    `select r.id, p.gateway_payment_id as "gatewayPaymentId", r.amount::text as amount
       from refunds r join payments p on p.id = r.payment_id
      where r.status = 'pending' and r.attempted_at < now() - interval '5 minutes'
      order by r.attempted_at limit 100`,
  );
  for (const refund of pending) {
    try {
      // Claim it first: another instance running this at the same moment skips it.
      const [claimed] = await sql(
        em,
        `update refunds set attempted_at = now()
          where id = ? and status = 'pending' and attempted_at < now() - interval '5 minutes'
          returning id`,
        [refund.id],
      );
      if (claimed === undefined) continue;
      const known = (await fetchPaymentRefunds(keys, refund.gatewayPaymentId)).find(
        (r) => r.receipt === refund.id,
      );
      if (known === undefined) {
        await send(em, config, keys, refund.id, refund.gatewayPaymentId, BigInt(refund.amount));
      } else {
        await settleRefund(em, config.timezone, known);
      }
    } catch (error) {
      onError(error);
    }
  }
}
