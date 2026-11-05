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
