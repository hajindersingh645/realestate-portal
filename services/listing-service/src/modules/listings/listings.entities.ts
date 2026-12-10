import { randomUUID } from 'node:crypto';
import type { ListingMediaKind, ListingPurpose, ListingStatus } from '@hanu/contracts';
import { uuidv7 } from '@hanu/service-kit';
import { Entity, Filter, Index, PrimaryKey, Property, Unique } from '@mikro-orm/decorators/es';

/**
 * A property for sale or rent. `accountId` is the professional account; null for a private
 * owner, who is `createdBy`. Money (`price`) is in minor units of the platform currency.
 */
@Entity({ tableName: 'listings' })
@Filter({ name: 'softDelete', cond: { deletedAt: null }, default: true })
@Index({ properties: ['status', 'publishedAt', 'id'] })
@Index({ properties: ['accountId', 'createdAt'] })
@Index({ properties: ['createdBy', 'createdAt'] })
@Index({ properties: ['cityId'] })
@Index({ properties: ['localityId'] })
@Index({ properties: ['propertyTypeId'] })
export class Listing {
  @PrimaryKey({ type: 'uuid' })
  id: string = randomUUID();

  @Property({ type: 'uuid', nullable: true })
  accountId?: string;

  @Property({ type: 'uuid' })
  createdBy!: string;

  @Property({ type: 'text' })
  status: ListingStatus = 'draft';

  @Property({ type: 'text' })
  purpose!: ListingPurpose;

  @Property({ type: 'uuid' })
  propertyTypeId!: string;

  @Property({ type: 'text' })
  title!: string;

  /** In the public URL, so unique across deleted rows too and never reused. */
  @Property({ type: 'text', unique: true })
  slug!: string;

  @Property({ type: 'text' })
  description!: string;

  @Property({ type: 'uuid' })
  cityId!: string;

  @Property({ type: 'uuid', nullable: true })
  localityId?: string;

  @Property({ type: 'text', nullable: true })
  projectName?: string;

  @Property({ type: 'text', nullable: true })
  address?: string;

  @Property({ type: 'bigint' })
  price!: bigint;

  @Property({ type: 'boolean' })
  priceNegotiable = false;

  @Property({ type: 'integer', nullable: true })
  bedrooms?: number;

  /** As typed, in `areaUnit`. */
  @Property({ type: 'decimal', precision: 12, scale: 2 })
  areaValue!: string;

  @Property({ type: 'text' })
  areaUnit!: string;

  /** The same area in the platform's base unit, for filters and sorting. */
  @Property({ type: 'decimal', precision: 14, scale: 2 })
  areaNormalized!: string;

  /** Fields by property kind (flat, house, plot, commercial), validated on write. */
  @Property({ type: 'json', defaultRaw: `'{}'` })
  attributes: Record<string, unknown> = {};

  @Property({ type: 'text[]', columnType: 'text[]', defaultRaw: `'{}'` })
  amenities: string[] = [];

  @Property({ type: 'text', nullable: true })
  projectLicenseNumber?: string;

  /** Normalised address plus locality, for duplicate checks. */
  @Property({ type: 'text', nullable: true })
  dedupeHash?: string;

  @Property({ type: 'Date', nullable: true })
  submittedAt?: Date;

  @Property({ type: 'Date', nullable: true })
  publishedAt?: Date;

  @Property({ type: 'Date', nullable: true })
  expiresAt?: Date;

  @Property({ type: 'Date' })
  createdAt = new Date();

  @Property({ type: 'Date', onUpdate: () => new Date() })
  updatedAt = new Date();

  @Property({ type: 'Date', nullable: true })
  deletedAt?: Date;
}

/** A photo or floor plan. `publicBlobName` is set only while the listing is live. */
@Entity({ tableName: 'listing_media' })
@Index({ properties: ['listingId', 'sort'] })
@Index({ properties: ['contentHash'] })
export class ListingMedia {
  @PrimaryKey({ type: 'uuid' })
  id: string = randomUUID();

  @Property({ type: 'uuid' })
  listingId!: string;

  @Property({ type: 'text' })
  kind!: ListingMediaKind;

  @Property({ type: 'text' })
  blobName!: string;

  @Property({ type: 'text', nullable: true })
  publicBlobName?: string;

  @Property({ type: 'text' })
  contentType!: string;

  @Property({ type: 'integer' })
  bytes!: number;

  /** Set by a consumer after upload, then used for duplicate checks. */
  @Property({ type: 'text', nullable: true })
  contentHash?: string;

  @Property({ type: 'integer' })
  sort = 0;

  @Property({ type: 'Date' })
  createdAt = new Date();
}

/** One row per live period, and what it cost. */
@Entity({ tableName: 'listing_activations' })
@Unique({ properties: ['listingId', 'seq'] })
export class ListingActivation {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'uuid' })
  listingId!: string;

  @Property({ type: 'integer' })
  seq!: number;

  /** `free` only while `listing.activation.free` is on (Phase 3); Phase 4 adds plan and points. */
  @Property({ type: 'text' })
  slotType!: string;

  @Property({ type: 'Date' })
  startsAt = new Date();

  @Property({ type: 'Date', nullable: true })
  endsAt?: Date;

  @Property({ type: 'text', nullable: true })
  endedReason?: string;
}

/** A signed-in buyer's message to the seller. One per user, listing and day. */
@Entity({ tableName: 'listing_enquiries' })
@Unique({ properties: ['listingId', 'userId', 'createdOn'] })
@Index({ properties: ['listingId', 'createdAt'] })
export class ListingEnquiry {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'uuid' })
  listingId!: string;

  @Property({ type: 'uuid' })
  userId!: string;

  @Property({ type: 'text' })
  message!: string;

  @Property({ type: 'date' })
  createdOn!: string;

  @Property({ type: 'Date' })
  createdAt = new Date();
}

/** For staff: a likely duplicate of another seller's live listing, or a user report. */
@Entity({ tableName: 'listing_flags' })
@Index({ properties: ['status', 'createdAt'] })
export class ListingFlag {
  @PrimaryKey({ type: 'uuid' })
  id: string = uuidv7();

  @Property({ type: 'uuid' })
  listingId!: string;

  @Property({ type: 'text' })
  kind!: 'duplicate' | 'user_report';

  @Property({ type: 'uuid', nullable: true })
  reporterUserId?: string;

  @Property({ type: 'uuid', nullable: true })
  matchedListingId?: string;

  @Property({ type: 'text', nullable: true })
  reasonCode?: string;

  @Property({ type: 'text', nullable: true })
  detail?: string;

  @Property({ type: 'text' })
  status = 'open';

  @Property({ type: 'uuid', nullable: true })
  resolvedBy?: string;

  @Property({ type: 'Date', nullable: true })
  resolvedAt?: Date;

  @Property({ type: 'Date' })
  createdAt = new Date();
}
