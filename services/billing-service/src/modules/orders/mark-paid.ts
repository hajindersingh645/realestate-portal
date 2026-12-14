import { EXCHANGES, ROUTING_KEYS, type OrderPaidPayload } from '@hanu/contracts';
import { audit, outboxAdd, sql, uuidv7, type Actor, type Em } from '@hanu/service-kit';
import type { GatewayPayment } from '../../razorpay.js';
import { issueInvoice, type Invoiced } from '../invoices/index.js';
import { applyMandate, type Cancelled } from '../mandates/index.js';
import { creditPurchase, startSubscription } from '../wallet/index.js';

export type PaidResult = 'paid' | 'already' | 'pending' | 'mismatch' | 'duplicate';

const SYSTEM: Actor = { service: 'billing-service', userId: null, ip: null };

interface OrderRow {
  id: string;
  userId: string;
  accountId: string | null;
  purpose: OrderPaidPayload['purpose'];
  referenceId: string | null;
  item: { id: string; name: string; months: number; points: number; limits: never };
  net: string;
  tax: string;
  billingDetails: Invoiced['billingDetails'];
  currency: string;
  total: string;
  status: string;
}

const ROW = `id, user_id as "userId", account_id as "accountId", purpose,
  reference_id as "referenceId", item, currency, total_amount::text as total, status,
  amount::text as net, tax_amount::text as tax, billing_details as "billingDetails"`;

async function record(tx: Em, orderId: string, payment: GatewayPayment): Promise<boolean> {
  const [row] = await sql(
    tx,
    `insert into payments (id, order_id, gateway_payment_id, status, method, amount, raw)
     values (?, ?, ?, ?, ?, ?, ?::jsonb) on conflict (gateway_payment_id) do nothing returning id`,
    [
      uuidv7(),
      orderId,
      payment.id,
      payment.status,
      payment.method ?? null,
      payment.amount,
      JSON.stringify(payment),
    ],
  );
  return row !== undefined;
}

async function flag(tx: Em, action: string, orderId: string, payment: GatewayPayment) {
  await audit(tx, EXCHANGES.billing, SYSTEM, {
    action,
    targetType: 'order',
    targetId: orderId,
    diff: { after: { paymentId: payment.id, amount: payment.amount, currency: payment.currency } },
  });
}

/**
 * The one place an order becomes paid: verify, webhook and reconciliation all come here, and
 * the row lock makes all but the first a no-op. An order already marked failed or expired is
 * still honoured, because the money has been taken (plan ruling 5).
 */
export async function markPaid(
  em: Em,
  orderId: string,
  payment: GatewayPayment,
  timeZone: string,
  replaced: Cancelled[] = [],
): Promise<PaidResult> {
  return await em.transactional(async (tx) => {
    // Lock the buyer (or requirement) before the order row, so two orders cannot deadlock.
    const [owner] = await sql<{ key: string }>(
      tx,
      'select coalesce(account_id, reference_id, user_id)::text as key from orders where id = ?',
      [orderId],
    );
    if (owner === undefined) return 'mismatch';
    await sql(tx, 'select pg_advisory_xact_lock(hashtext(?))', [owner.key]);
    const [order] = await sql<OrderRow>(tx, `select ${ROW} from orders where id = ? for update`, [
      orderId,
    ]);
    if (order === undefined) return 'mismatch';
    if (order.status === 'paid') return 'already';
    if (payment.status !== 'captured') return 'pending';
    if (BigInt(payment.amount) !== BigInt(order.total) || payment.currency !== order.currency) {
      // `failed` takes it out of reconciliation; audited on that move only.
      const [first] = await sql(
        tx,
        `update orders set status = 'failed' where id = ? and status <> 'failed' returning id`,
        [order.id],
      );
      if (first !== undefined) await flag(tx, 'payment.mismatch', order.id, payment);
      return 'mismatch';
    }

    if (order.purpose === 'requirement_fee') {
      const others = `purpose = 'requirement_fee' and reference_id = ? and id <> ?`;
      await sql(tx, `update orders set status = 'expired' where ${others} and status = 'created'`, [
        order.referenceId,
        order.id,
      ]);
      const [paid] = await sql(tx, `select 1 from orders where ${others} and status = 'paid'`, [
        order.referenceId,
        order.id,
      ]);
      if (paid !== undefined) {
        // Paid twice: keep the record, fulfil nothing, and tell staff to refund it.
        if (await record(tx, order.id, payment)) {
          await flag(tx, 'payment.needs_refund', order.id, payment);
        }
        return 'duplicate';
      }
    }

    await sql(tx, `update orders set status = 'paid' where id = ?`, [order.id]);
    await record(tx, order.id, payment);
    const accountId = order.accountId ?? '';
    if (order.purpose === 'subscription') {
      await startSubscription(tx, {
        accountId,
        orderId: order.id,
        planPriceId: order.item.id,
        months: order.item.months,
        limits: order.item.limits,
      });
      replaced.push(...(await applyMandate(tx, order.id, accountId, payment.token_id)));
    } else if (order.purpose === 'point_pack') {
      await creditPurchase(tx, { accountId, orderId: order.id, points: order.item.points });
    }
    await issueInvoice(tx, order, timeZone);
    const event: OrderPaidPayload = {
      orderId: order.id,
      purpose: order.purpose,
      referenceId: order.referenceId,
      userId: order.userId,
      accountId: order.accountId,
    };
    await outboxAdd(tx, {
      exchange: EXCHANGES.billing,
      routingKey: ROUTING_KEYS.orderPaid,
      producer: SYSTEM.service,
      payload: event,
    });
    return 'paid';
  });
}
