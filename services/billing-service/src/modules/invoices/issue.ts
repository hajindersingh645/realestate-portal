import { EXCHANGES, ROUTING_KEYS, type InvoiceIssuedPayload } from '@hanu/contracts';
import { getSetting, outboxAdd, sql, uuidv7, type Em } from '@hanu/service-kit';
import { financialYear, nextNumber, splitGst } from './numbering.js';

export interface Seller {
  legalName: string;
  address: string;
  stateCode: string;
  gstin: string;
  pan: string;
  sac: string;
  invoicePrefix: string;
  isDefault: boolean;
}

export interface Invoiced {
  id: string;
  userId: string;
  currency: string;
  net: string;
  tax: string;
  total: string;
  item: { name: string; taxRate?: number };
  billingDetails: { name: string; address: string; stateCode: string; gstin?: string };
}

/**
 * The tax invoice of a paid order, written in the payment's transaction. Seller, customer and
 * tax are copied in: it must keep showing what was true today.
 */
export async function issueInvoice(tx: Em, order: Invoiced, timeZone: string): Promise<void> {
  const sellers = await getSetting<Seller[]>(tx, 'seller.registrations');
  const customer = order.billingDetails;
  // The registration in the customer's state, else the default one.
  const seller =
    sellers.find((s) => s.stateCode === customer.stateCode) ??
    sellers.find((s) => s.isDefault) ??
    sellers[0];
  if (seller === undefined) throw new Error('No seller registration is set');
  const { splitWithinState } = await getSetting<{ splitWithinState: boolean }>(tx, 'tax');
  const within = splitWithinState && seller.stateCode === customer.stateCode;

  const id = uuidv7();
  const number = await nextNumber(tx, seller.invoicePrefix, financialYear(new Date(), timeZone));
  await sql(
    tx,
    `insert into invoices (id, kind, order_id, number, currency, seller, customer, lines, tax, total_amount)
     values (?, 'invoice', ?, ?, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb, ?)`,
    [
      id,
      order.id,
      number,
      order.currency,
      JSON.stringify(seller),
      JSON.stringify(customer),
      JSON.stringify([{ description: order.item.name, sac: seller.sac, amount: order.net }]),
      JSON.stringify({
        ratePercent: order.item.taxRate ?? 0,
        taxable: order.net,
        ...splitGst(BigInt(order.tax), within),
      }),
      order.total,
    ],
  );
  const event: InvoiceIssuedPayload = { invoiceId: id, orderId: order.id, userId: order.userId };
  await outboxAdd(tx, {
    exchange: EXCHANGES.billing,
    routingKey: ROUTING_KEYS.invoiceIssued,
    producer: 'billing-service',
    payload: event,
  });
}
