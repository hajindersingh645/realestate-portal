/** Sent once when an order is paid. Lead publishes a requirement whose fee this was. */
export interface OrderPaidPayload {
  orderId: string;
  purpose: 'subscription' | 'point_pack' | 'requirement_fee';
  /** The requirement, for a fee; otherwise null. */
  referenceId: string | null;
  userId: string;
  accountId: string | null;
}

/** An invoice was written; billing renders its PDF. */
export interface InvoiceIssuedPayload {
  invoiceId: string;
  orderId: string;
  userId: string;
}
