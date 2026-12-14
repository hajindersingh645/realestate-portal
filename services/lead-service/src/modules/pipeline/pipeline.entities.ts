import { uuidv7 } from '@hanu/service-kit';
import { Entity, Index, PrimaryKey, Property, Unique } from '@mikro-orm/decorators/es';

/** Append-only: each stage a lead reached, once. */
@Entity({ tableName: 'lead_stage_events' })
@Unique({ properties: ['unlockId', 'stage'] })
export class LeadStageEvent {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'uuid' })
  unlockId!: string;

  @Property({ type: 'text' })
  stage!: string;

  @Property({ type: 'text', nullable: true })
  lostReasonCode?: string;

  @Property({ type: 'text', nullable: true })
  note?: string;

  @Property({ type: 'uuid' })
  userId!: string;

  @Property({ type: 'Date' })
  createdAt = new Date();
}

/** The account's private notes on a lead. */
@Entity({ tableName: 'lead_notes' })
@Index({ properties: ['unlockId', 'createdAt'] })
export class LeadNote {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'uuid' })
  unlockId!: string;

  @Property({ type: 'uuid' })
  userId!: string;

  @Property({ type: 'text' })
  body!: string;

  @Property({ type: 'Date' })
  createdAt = new Date();
}
