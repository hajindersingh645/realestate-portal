import { randomUUID } from 'node:crypto';
import { Entity, Filter, PrimaryKey, Property } from '@mikro-orm/decorators/es';

/**
 * A family of location pages: `/<urlPrefix>-<city>[/<locality>]`. A property category names a
 * purpose and a property kind; a directory category names an account type. The checks that
 * tie the columns to `kind` live in the migration. The prefix appears in URLs, so it stays
 * unique even after a soft delete.
 */
@Entity({ tableName: 'categories' })
@Filter({ name: 'softDelete', cond: { deletedAt: null }, default: true })
export class Category {
  @PrimaryKey({ type: 'uuid' })
  id: string = randomUUID();

  /** property | directory */
  @Property({ type: 'text' })
  kind!: string;

  @Property({ type: 'text', unique: true })
  urlPrefix!: string;

  @Property({ type: 'text' })
  name!: string;

  /** sale | rent; property categories only. */
  @Property({ type: 'text', nullable: true })
  purpose?: string;

  /** flat | house | plot | commercial; property categories only. */
  @Property({ type: 'text', nullable: true })
  propertyKind?: string;

  /** agent | consultant | agency; directory categories only. */
  @Property({ type: 'text', nullable: true })
  accountType?: string;

  @Property({ type: 'boolean' })
  isActive = true;

  @Property({ type: 'integer' })
  sort = 0;

  @Property({ type: 'Date' })
  createdAt = new Date();

  @Property({ type: 'Date', onUpdate: () => new Date() })
  updatedAt = new Date();

  @Property({ type: 'Date', nullable: true })
  deletedAt?: Date;
}
