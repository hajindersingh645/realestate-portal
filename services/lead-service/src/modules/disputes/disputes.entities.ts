import { uuidv7 } from '@hanu/service-kit';
import { Entity, Index, PrimaryKey, Property } from '@mikro-orm/decorators/es';

/** A professional's claim that a lead was bad, and staff's decision on it (§7.6). */
@Entity({ tableName: 'lead_disputes' })
@Index({ properties: ['status', 'createdAt'] })
export class LeadDispute {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'uuid' })
  unlockId!: string;

  /** Set when staff opened it because another case found the requirement fake. */
  @Property({ type: 'uuid', nullable: true })
  parentDisputeId?: string;

  @Property({ type: 'uuid', nullable: true })
  raisedByUserId?: string;

  @Property({ type: 'text' })
  reasonCode!: string;

  @Property({ type: 'text', nullable: true })
  detail?: string;

  @Property({ type: 'text' })
  status = 'open';

  @Property({ type: 'text', nullable: true })
  outcomeCode?: string;

  @Property({ type: 'uuid', nullable: true })
  decidedBy?: string;

  @Property({ type: 'Date', nullable: true })
  decidedAt?: Date;

  @Property({ type: 'text', nullable: true })
  decisionNote?: string;

  @Property({ type: 'Date' })
  createdAt = new Date();
}

/** Append-only case file: each step staff took. */
@Entity({ tableName: 'lead_dispute_entries' })
@Index({ properties: ['disputeId', 'createdAt'] })
export class LeadDisputeEntry {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'uuid' })
  disputeId!: string;

  @Property({ type: 'uuid' })
  actorUserId!: string;

  @Property({ type: 'text' })
  actionCode!: string;

  @Property({ type: 'text', nullable: true })
  note?: string;

  @Property({ type: 'Date' })
  createdAt = new Date();
}
