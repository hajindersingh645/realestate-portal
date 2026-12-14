import { Entity, PrimaryKey, Property, Unique } from '@mikro-orm/decorators/es';
import { uuidv7 } from '@hanu/service-kit';

/** A legal record: seller, customer, lines and tax are copied in and never change. */
@Entity({ tableName: 'invoices' })
@Unique({ properties: ['number'] })
export class Invoice {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'text' })
  kind: 'invoice' | 'credit_note' = 'invoice';

  @Property({ type: 'uuid' })
  orderId!: string;

  @Property({ type: 'uuid', nullable: true })
  refundId?: string;

  @Property({ type: 'uuid', nullable: true })
  refInvoiceId?: string;

  @Property({ type: 'text' })
  number!: string;

  @Property({ type: 'text' })
  currency!: string;

  @Property({ type: 'json' })
  seller!: Record<string, unknown>;

  @Property({ type: 'json' })
  customer!: Record<string, unknown>;

  @Property({ type: 'json' })
  lines!: unknown[];

  @Property({ type: 'json' })
  tax!: Record<string, unknown>;

  @Property({ type: 'bigint' })
  totalAmount!: bigint;

  @Property({ type: 'text', nullable: true })
  pdfBlob?: string;

  @Property({ type: 'Date', defaultRaw: 'now()' })
  issuedAt = new Date();
}

@Entity({ tableName: 'invoice_counters' })
export class InvoiceCounter {
  @PrimaryKey({ type: 'text' })
  series!: string;

  @PrimaryKey({ type: 'text' })
  financialYear!: string;

  @Property({ type: 'integer' })
  lastNumber!: number;
}
