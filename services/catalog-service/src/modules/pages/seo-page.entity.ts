import { randomUUID } from 'node:crypto';
import { Entity, Filter, PrimaryKey, Property } from '@mikro-orm/decorators/es';

export interface Faq {
  question: string;
  answer: string;
}

/**
 * Staff overrides for one location page (a category in a city or a locality). Pages are
 * computed from categories and locations; a row exists only when staff change something.
 * `content` is HTML sanitised when saved. One live row per page (partial unique index).
 */
@Entity({ tableName: 'seo_pages' })
@Filter({ name: 'softDelete', cond: { deletedAt: null }, default: true })
export class SeoPage {
  @PrimaryKey({ type: 'uuid' })
  id: string = randomUUID();

  @Property({ type: 'uuid' })
  categoryId!: string;

  /** A city or a locality. */
  @Property({ type: 'uuid' })
  locationId!: string;

  /** false: the page answers 404. */
  @Property({ type: 'boolean' })
  enabled = true;

  @Property({ type: 'text', nullable: true })
  metaTitle?: string;

  @Property({ type: 'text', nullable: true })
  metaDescription?: string;

  @Property({ type: 'text', nullable: true })
  h1?: string;

  @Property({ type: 'text', nullable: true })
  intro?: string;

  @Property({ type: 'text', nullable: true })
  content?: string;

  @Property({ type: 'json' })
  faqs: Faq[] = [];

  @Property({ type: 'uuid', nullable: true })
  updatedBy?: string;

  @Property({ type: 'Date' })
  createdAt = new Date();

  @Property({ type: 'Date', onUpdate: () => new Date() })
  updatedAt = new Date();

  @Property({ type: 'Date', nullable: true })
  deletedAt?: Date;
}
