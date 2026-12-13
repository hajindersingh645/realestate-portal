/** A buyer's requirement, from draft to its end (design phase 3, §3A). */
export const REQUIREMENT_STATUSES = [
  'draft',
  'pending_review',
  'rejected',
  'pending_payment',
  'live',
  'expired',
  'closed',
  'hidden',
  'fake',
] as const;
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number];

export const REQUIREMENT_PURPOSES = ['buy', 'rent'] as const;
export type RequirementPurpose = (typeof REQUIREMENT_PURPOSES)[number];

/** Sent on `requirement.approved` (status live or pending_payment) and `requirement.rejected`. */
export interface RequirementDecisionPayload {
  requirementId: string;
  buyerUserId: string;
  status: 'live' | 'pending_payment' | 'rejected';
  reason: string | null;
}

/** What staff can do to a requirement. Every action but `approve` needs a reason. */
export const REQUIREMENT_DECISIONS = ['approve', 'reject', 'hide', 'fake'] as const;
export type RequirementDecision = (typeof REQUIREMENT_DECISIONS)[number];

/** Sent once when an unlock is paid: the buyer is told who now has their contact. */
export interface LeadUnlockedPayload {
  requirementId: string;
  buyerUserId: string;
  accountId: string;
  professionalName: string;
}
