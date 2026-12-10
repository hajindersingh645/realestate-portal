/** A listing, from draft to its end (design phase 3, §3B; architecture §8.1). */
export const LISTING_STATUSES = [
  'draft',
  'pending_review',
  'rejected',
  'live',
  'paused',
  'expired',
  'hidden',
  'removed',
] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const LISTING_PURPOSES = ['sale', 'rent'] as const;
export type ListingPurpose = (typeof LISTING_PURPOSES)[number];

export const LISTING_MEDIA_KINDS = ['photo', 'floor_plan'] as const;
export type ListingMediaKind = (typeof LISTING_MEDIA_KINDS)[number];

/** What staff can do to a listing. Every action but `approve` needs a reason. */
export const LISTING_DECISIONS = ['approve', 'reject', 'hide', 'remove'] as const;
export type ListingDecision = (typeof LISTING_DECISIONS)[number];

/** Sent on `listing.approved` (status live) and `listing.rejected`, to text the seller. */
export interface ListingDecisionPayload {
  listingId: string;
  sellerUserId: string;
  status: 'live' | 'rejected';
  reason: string | null;
}
