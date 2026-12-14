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

/** A lead reached a pipeline stage, once per stage: billing may pay a reward. */
export interface LeadStageReachedPayload {
  unlockId: string;
  accountId: string;
  stage: string;
}

/** A dispute was decided; the professional is told the result and, if rejected, why. */
export interface LeadDisputeDecidedPayload {
  disputeId: string;
  unlockId: string;
  requirementId: string;
  accountId: string;
  /** Who unlocked the lead: the person to tell. */
  userId: string;
  status: 'approved' | 'rejected';
  decisionNote: string;
}

/** Sent once when an unlock is paid: the buyer is told who now has their contact. */
export interface LeadUnlockedPayload {
  requirementId: string;
  buyerUserId: string;
  accountId: string;
  professionalName: string;
}
