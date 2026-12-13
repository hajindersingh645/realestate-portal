import { Entity, Index, PrimaryKey, Property, Unique } from '@mikro-orm/decorators/es';
import { uuidv7 } from '@hanu/service-kit';

@Entity({ tableName: 'orders' })
@Unique({ properties: ['userId', 'idempotencyKey'] })
@Unique({ properties: ['gatewayOrderId'] })
@Index({ properties: ['status', 'createdAt'] })
export class Order {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'uuid' })
  userId!: string;

  @Property({ type: 'uuid', nullable: true })
  accountId?: string;

  @Property({ type: 'text' })
  purpose!: 'subscription' | 'point_pack' | 'requirement_fee';

  /** What was bought, copied at order time. */
  @Property({ type: 'json' })
  item!: Record<string, unknown>;

  @Property({ type: 'uuid', nullable: true })
  referenceId?: string;

  @Property({ type: 'text' })
  currency!: string;

  @Property({ type: 'bigint' })
  amount!: bigint;

  @Property({ type: 'bigint' })
  taxAmount!: bigint;

  @Property({ type: 'bigint' })
  totalAmount!: bigint;

  @Property({ type: 'json' })
  billingDetails!: Record<string, unknown>;

  @Property({ type: 'text' })
  status: 'created' | 'paid' | 'failed' | 'expired' = 'created';

  @Property({ type: 'text' })
  idempotencyKey!: string;

  @Property({ type: 'text' })
  gateway = 'razorpay';

  @Property({ type: 'text', nullable: true })
  gatewayOrderId?: string;

  /** Set before an automatic debit is asked for, so it is asked for once. */
  @Property({ type: 'Date', nullable: true })
  debitRequestedAt?: Date;

  @Property({ type: 'Date', defaultRaw: 'now()' })
  createdAt = new Date();
}

@Entity({ tableName: 'payments' })
@Unique({ properties: ['gatewayPaymentId'] })
export class Payment {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'uuid' })
  orderId!: string;

  @Property({ type: 'text' })
  gatewayPaymentId!: string;

  @Property({ type: 'text' })
  status!: string;

  @Property({ type: 'text', nullable: true })
  method?: string;

  @Property({ type: 'bigint' })
  amount!: bigint;

  @Property({ type: 'json' })
  raw!: Record<string, unknown>;

  @Property({ type: 'Date', defaultRaw: 'now()' })
  createdAt = new Date();
}

/** The dedupe of gateway webhooks. */
@Entity({ tableName: 'webhook_events' })
@Unique({ properties: ['gateway', 'eventId'] })
export class WebhookEvent {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'text' })
  gateway!: string;

  @Property({ type: 'text' })
  eventId!: string;

  @Property({ type: 'json' })
  payload!: Record<string, unknown>;

  @Property({ type: 'Date', nullable: true })
  processedAt?: Date;
}
