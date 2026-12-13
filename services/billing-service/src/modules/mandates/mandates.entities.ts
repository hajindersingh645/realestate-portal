import { uuidv7 } from '@hanu/service-kit';
import { Entity, PrimaryKey, Property, Unique } from '@mikro-orm/decorators/es';

/** A customer's permission to debit the next periods. `pending` until the first payment. */
@Entity({ tableName: 'payment_mandates' })
@Unique({ properties: ['orderId'] })
export class PaymentMandate {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'uuid' })
  accountId!: string;

  @Property({ type: 'uuid' })
  userId!: string;

  /** The order it was authorised with. */
  @Property({ type: 'uuid' })
  orderId!: string;

  @Property({ type: 'text' })
  gateway = 'razorpay';

  @Property({ type: 'text' })
  gatewayCustomerId!: string;

  /** The gateway's token; known once the first payment is captured. */
  @Property({ type: 'text', nullable: true })
  gatewayMandateId?: string;

  @Property({ type: 'text' })
  method!: string;

  @Property({ type: 'text' })
  email!: string;

  @Property({ type: 'text' })
  phone!: string;

  @Property({ type: 'bigint' })
  maxAmount!: bigint;

  @Property({ type: 'text' })
  status = 'pending';

  @Property({ type: 'Date' })
  consentedAt = new Date();
}
