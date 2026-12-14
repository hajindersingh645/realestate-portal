import { Entity, Index, PrimaryKey, Property, Unique } from '@mikro-orm/decorators/es';
import { uuidv7 } from '@hanu/service-kit';

/** One row per paid period. "Expired" is `period_end` in the past, not a stored state. */
@Entity({ tableName: 'subscriptions' })
@Unique({ properties: ['orderId'] })
@Index({ properties: ['accountId', 'periodEnd'] })
export class Subscription {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'uuid' })
  accountId!: string;

  @Property({ type: 'uuid' })
  planPriceId!: string;

  @Property({ type: 'uuid' })
  orderId!: string;

  @Property({ type: 'text' })
  status: 'active' | 'cancelled' = 'active';

  @Property({ type: 'Date' })
  periodStart!: Date;

  @Property({ type: 'Date' })
  periodEnd!: Date;

  @Property({ type: 'json' })
  limits!: { leadUnlocks: number; activeListings: number };

  @Property({ type: 'integer', default: 0 })
  leadUnlocksUsed = 0;

  @Property({ type: 'boolean', default: false })
  autoRenew = false;

  @Property({ type: 'Date', nullable: true })
  expiredEventAt?: Date;
}

/** A dated credit. The balance is the sum of what is left in the unexpired ones. */
@Entity({ tableName: 'point_lots' })
@Index({ properties: ['accountId', 'expiresAt'] })
@Unique({ properties: ['id', 'accountId'] })
export class PointLot {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'uuid' })
  accountId!: string;

  @Property({ type: 'integer' })
  pointsTotal!: number;

  @Property({ type: 'integer' })
  pointsRemaining!: number;

  @Property({ type: 'Date' })
  expiresAt!: Date;

  @Property({ type: 'uuid', nullable: true })
  orderId?: string;

  @Property({ type: 'uuid', nullable: true })
  refundChargeId?: string;

  @Property({ type: 'text', nullable: true })
  rewardKey?: string;

  @Property({ type: 'uuid', nullable: true })
  grantedBy?: string;

  @Property({ type: 'text', nullable: true })
  grantReason?: string;

  @Property({ type: 'Date', defaultRaw: 'now()' })
  createdAt = new Date();
}

/** Append-only. */
@Entity({ tableName: 'point_ledger' })
@Index({ properties: ['accountId', 'createdAt'] })
export class PointLedger {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'uuid' })
  accountId!: string;

  @Property({ type: 'uuid' })
  lotId!: string;

  @Property({ type: 'uuid', nullable: true })
  chargeId?: string;

  @Property({ type: 'integer' })
  delta!: number;

  @Property({ type: 'text' })
  reason!: string;

  @Property({ type: 'uuid', nullable: true })
  createdBy?: string;

  @Property({ type: 'Date', defaultRaw: 'now()' })
  createdAt = new Date();
}

/** Every spend of quota or points, keyed so a repeat never spends twice. */
@Entity({ tableName: 'charges' })
@Unique({ properties: ['idempotencyKey'] })
export class Charge {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'text' })
  idempotencyKey!: string;

  /** Null only for a refund that arrived before its charge (plan ruling 3). */
  @Property({ type: 'uuid', nullable: true })
  accountId?: string;

  @Property({ type: 'text', nullable: true })
  action?: string;

  @Property({ type: 'uuid', nullable: true })
  referenceId?: string;

  @Property({ type: 'text', nullable: true })
  source?: 'quota' | 'points';

  @Property({ type: 'uuid', nullable: true })
  subscriptionId?: string;

  @Property({ type: 'integer', default: 0 })
  points = 0;

  @Property({ type: 'text' })
  status!: 'applied' | 'declined' | 'refunded';

  @Property({ type: 'text', nullable: true })
  declineReason?: string;

  @Property({ type: 'Date', defaultRaw: 'now()' })
  createdAt = new Date();

  @Property({ type: 'Date', nullable: true })
  refundedAt?: Date;
}
