import { getSetting, sql, uuidv7, type Em } from '@hanu/service-kit';

export interface MandateRequest {
  method: 'card' | 'upi';
  email: string;
  phone: string;
}

export async function autoRenewOpen(em: Em): Promise<boolean> {
  return (await getSetting<string>(em, 'subscription.renewalMode')) === 'auto';
}

export async function recordConsent(
  tx: Em,
  input: MandateRequest & {
    accountId: string;
    userId: string;
    orderId: string;
    gatewayCustomerId: string;
    maxAmount: string;
  },
): Promise<void> {
  await sql(
    tx,
    `insert into payment_mandates (id, account_id, user_id, order_id, gateway, gateway_customer_id,
                                   method, email, phone, max_amount, status, consented_at)
     values (?, ?, ?, ?, 'razorpay', ?, ?, ?, ?, ?, 'pending', now())`,
    [
      uuidv7(),
      input.accountId,
      input.userId,
      input.orderId,
      input.gatewayCustomerId,
      input.method,
      input.email,
      input.phone,
      input.maxAmount,
    ],
  );
}

/**
 * Runs inside `markPaid`: the authorising payment activates its mandate in place of any older
 * one, and a period bought by an account with an active mandate renews itself.
 */
export async function applyMandate(
  tx: Em,
  orderId: string,
  accountId: string,
  mandateId: string | undefined,
): Promise<Cancelled[]> {
  let replaced: Cancelled[] = [];
  if (mandateId !== undefined) {
    const [waiting] = await sql(
      tx,
      `select 1 from payment_mandates where order_id = ? and status = 'pending' for update`,
      [orderId],
    );
    if (waiting !== undefined) {
      replaced = await sql<Cancelled>(
        tx,
        `update payment_mandates set status = 'cancelled' where account_id = ? and status = 'active'
         returning gateway_customer_id as "customerId", gateway_mandate_id as "tokenId"`,
        [accountId],
      );
      await sql(
        tx,
        `update payment_mandates set status = 'active', gateway_mandate_id = ? where order_id = ?`,
        [mandateId, orderId],
      );
    }
  }
  await sql(
    tx,
    `update subscriptions set auto_renew = true
      where order_id = ? and exists (select 1 from payment_mandates m
                                      where m.account_id = ? and m.status = 'active')`,
    [orderId, accountId],
  );
  return replaced;
}

export interface Cancelled {
  customerId: string;
  tokenId: string | null;
}

/** Stops renewal at once: debits are only ever started by us, from an active row. */
async function cancelWhere(em: Em, where: string, value: string): Promise<Cancelled[]> {
  return await em.transactional(async (tx) => {
    const rows = await sql<Cancelled & { accountId: string }>(
      tx,
      `update payment_mandates set status = 'cancelled'
        where ${where} and status <> 'cancelled'
       returning account_id as "accountId", gateway_customer_id as "customerId",
                 gateway_mandate_id as "tokenId"`,
      [value],
    );
    for (const row of rows) {
      await sql(tx, 'update subscriptions set auto_renew = false where account_id = ?', [
        row.accountId,
      ]);
    }
    return rows;
  });
}

export const cancelForAccount = (em: Em, accountId: string): Promise<Cancelled[]> =>
  cancelWhere(em, 'account_id = ?', accountId);

/** The gateway says the customer or bank withdrew it. */
export const cancelByToken = (em: Em, tokenId: string): Promise<Cancelled[]> =>
  cancelWhere(em, 'gateway_mandate_id = ?', tokenId);

export async function mandateOf(
  em: Em,
  accountId: string | undefined,
): Promise<{ available: boolean; active: boolean; method: string | null }> {
  const [row] =
    accountId === undefined
      ? []
      : await sql<{ method: string }>(
          em,
          `select method from payment_mandates where account_id = ? and status = 'active'`,
          [accountId],
        );
  return {
    available: await autoRenewOpen(em),
    active: row !== undefined,
    method: row?.method ?? null,
  };
}
