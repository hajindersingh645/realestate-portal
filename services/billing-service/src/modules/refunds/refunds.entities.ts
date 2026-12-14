import { uuidv7 } from '@hanu/service-kit';
import { Entity, Index, PrimaryKey, Property } from '@mikro-orm/decorators/es';

/** Money given back on a paid order, whole or in part. The order itself is never changed. */
@Entity({ tableName: 'refunds' })
@Index({ properties: ['orderId'] })
export class Refund {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'uuid' })
  orderId!: string;

  @Property({ type: 'uuid' })
  paymentId!: string;

  @Property({ type: 'bigint' })
  amount!: bigint;

  @Property({ type: 'text' })
  reason!: string;

  @Property({ type: 'text' })
  status = 'pending';

  @Property({ type: 'text', nullable: true })
  gatewayRefundId?: string;

  @Property({ type: 'uuid', nullable: true })
  requestedBy?: string;

  @Property({ type: 'Date' })
  createdAt = new Date();

  @Property({ type: 'Date', nullable: true })
  processedAt?: Date;

  @Property({ type: 'Date' })
  attemptedAt = new Date();
}
