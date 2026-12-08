import { randomUUID } from 'node:crypto';
import { Entity, Filter, PrimaryKey, Property } from '@mikro-orm/decorators/es';

/**
 * A slug a city, a locality or a category prefix used to have. Old URLs resolve through it to
 * a 301. `scopeId` is the parent city for a locality and null otherwise, matching where the
 * slug is unique. Soft-deleted when the old slug is taken again.
 */
@Entity({ tableName: 'slug_aliases' })
@Filter({ name: 'softDelete', cond: { deletedAt: null }, default: true })
export class SlugAlias {
  @PrimaryKey({ type: 'uuid' })
  id: string = randomUUID();

  /** location | category */
  @Property({ type: 'text' })
  entityType!: string;

  @Property({ type: 'uuid' })
  entityId!: string;

  @Property({ type: 'uuid', nullable: true })
  scopeId?: string;

  @Property({ type: 'text' })
  oldSlug!: string;

  @Property({ type: 'Date' })
  createdAt = new Date();

  @Property({ type: 'Date', nullable: true })
  deletedAt?: Date;
}
