import { Entity, PrimaryKey, Property, Unique } from '@mikro-orm/decorators/es';
import { uuidv7 } from '@hanu/service-kit';

/*
 * Nothing sold is edited or deleted (architecture §9.4): a change is a new row and a retired row
 * stays. So these have `is_active` and no soft-delete filter.
 */

/** One row per version of a plan. */
@Entity({ tableName: 'plans' })
@Unique({ properties: ['code', 'version'] })
export class Plan {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'text' })
  code!: string;

  @Property({ type: 'integer' })
  version!: number;

  @Property({ type: 'text' })
  name!: string;

  @Property({ type: 'text[]', columnType: 'text[]' })
  accountTypes!: string[];

  @Property({ type: 'json' })
  limits!: { leadUnlocks: number; activeListings: number };

  @Property({ type: 'boolean' })
  isCurrent = true;

  @Property({ type: 'boolean' })
  isActive = true;

  @Property({ type: 'integer' })
  sort = 0;

  @Property({ type: 'uuid', nullable: true })
  createdBy?: string;

  @Property({ type: 'Date', defaultRaw: 'now()' })
  createdAt = new Date();
}

@Entity({ tableName: 'plan_prices' })
export class PlanPrice {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'uuid' })
  planId!: string;

  @Property({ type: 'text' })
  interval!: 'monthly' | 'quarterly' | 'yearly';

  /** Minor units of the platform currency, GST included. */
  @Property({ type: 'bigint' })
  amount!: bigint;

  @Property({ type: 'boolean' })
  isActive = true;

  @Property({ type: 'uuid', nullable: true })
  createdBy?: string;

  @Property({ type: 'Date', defaultRaw: 'now()' })
  createdAt = new Date();
}

@Entity({ tableName: 'point_packs' })
export class PointPack {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'integer' })
  points!: number;

  @Property({ type: 'bigint' })
  price!: bigint;

  @Property({ type: 'boolean' })
  isActive = true;

  @Property({ type: 'uuid', nullable: true })
  createdBy?: string;

  @Property({ type: 'Date', defaultRaw: 'now()' })
  createdAt = new Date();

  @Property({ type: 'uuid', nullable: true })
  retiredBy?: string;

  @Property({ type: 'Date', nullable: true })
  retiredAt?: Date;
}
