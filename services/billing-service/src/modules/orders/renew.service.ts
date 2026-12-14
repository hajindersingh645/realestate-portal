import { sql, type Em } from '@hanu/service-kit';
import { chargeToken } from '../../razorpay.js';
import { autoRenewOpen } from '../mandates/index.js';
import { createOrder, type OrdersConfig } from './orders.service.js';
import type { BillingDetails } from './pricing.js';

interface Due {
  subscriptionId: string;
  accountId: string;
  userId: string;
  priceId: string;
  amount: string;
  billingDetails: BillingDetails;
  customerId: string;
  tokenId: string;
  email: string;
  phone: string;
}

/**
 * Auto mode: for periods ending within a day, makes the next order (key `renew:<subscription>`,
 * so never twice) and asks the gateway to debit the mandate once. The money arrives by webhook
 * like any payment; a debit that fails lets the plan lapse.
 */
export async function renewSubscriptions(
  em: Em,
  config: OrdersConfig,
  onError: (error: unknown) => void,
): Promise<void> {
  const keys = config.razorpay;
  if (keys === undefined || !(await autoRenewOpen(em))) return;
  // The plan as it is sold today, at today's price, within what the customer consented to.
  const due = await sql<Due>(
    em,
    `select s.id as "subscriptionId", s.account_id as "accountId", m.user_id as "userId",
            now_price.id as "priceId", now_price.amount::text as amount,
            o.billing_details as "billingDetails", m.gateway_customer_id as "customerId",
            m.gateway_mandate_id as "tokenId", m.email, m.phone
       from subscriptions s
       join orders o on o.id = s.order_id
       join payment_mandates m on m.account_id = s.account_id and m.status = 'active'
       join plan_prices old_price on old_price.id = s.plan_price_id
       join plans old_plan on old_plan.id = old_price.plan_id
       join plans plan on plan.code = old_plan.code and plan.is_current and plan.is_active
       join plan_prices now_price on now_price.plan_id = plan.id and now_price.is_active
                                 and now_price."interval" = old_price."interval"
      where s.auto_renew and s.status = 'active'
        and s.period_end > now() and s.period_end <= now() + interval '1 day'
        and now_price.amount <= m.max_amount
        and not exists (select 1 from subscriptions later
                         where later.account_id = s.account_id and later.status = 'active'
                           and later.period_end > s.period_end)
        and not exists (select 1 from orders r
                         where r.user_id = m.user_id and r.idempotency_key = 'renew:' || s.id
                           and r.debit_requested_at is not null)
      order by s.period_end limit 500`,
  );
  for (const item of due) {
    try {
      const key = `renew:${item.subscriptionId}`;
      const [kept] = await sql<{ priceId: string }>(
        em,
        `select item->>'id' as "priceId" from orders where user_id = ? and idempotency_key = ?`,
        [item.userId, key],
      );
      const checkout = await createOrder(
        em,
        config,
        { userId: item.userId, accountId: item.accountId, accountStatus: 'approved' },
        key,
        {
          type: 'subscription',
          planPriceId: kept?.priceId ?? item.priceId,
          billingDetails: item.billingDetails,
        },
      );
      // Claimed before the call: an unanswered debit is never asked for again.
      const [claimed] = await sql(
        em,
        `update orders set debit_requested_at = now()
          where id = ? and status = 'created' and debit_requested_at is null returning id`,
        [checkout.orderId],
      );
      if (claimed === undefined) continue;
      await chargeToken(keys, {
        email: item.email,
        contact: item.phone,
        amount: Number(checkout.amount),
        currency: checkout.currency,
        order_id: checkout.gatewayOrderId,
        customer_id: item.customerId,
        token: item.tokenId,
      });
    } catch (error) {
      onError(error);
    }
  }
}
