import { internalGet, internalPost } from '@hanu/service-kit';

export interface Entitlements {
  subscribed: boolean;
  /** Listings the running plan covers. */
  activeListings: number;
}

export async function entitlements(billingUrl: string, accountId: string): Promise<Entitlements> {
  return await internalGet<Entitlements>(billingUrl, `/internal/entitlements/${accountId}`);
}

export async function chargeListing(
  billingUrl: string,
  input: { key: string; accountId: string; listingId: string },
): Promise<{ status: 'applied' | 'declined' | 'refunded' }> {
  return await internalPost(billingUrl, '/internal/charges', {
    idempotencyKey: input.key,
    accountId: input.accountId,
    action: 'listing.activation',
    referenceId: input.listingId,
  });
}

/**
 * A key a plan slot was used instead of: gives back anything an earlier attempt, whose answer
 * was lost, spent on it. Best effort, after the activation is committed.
 */
export async function releaseCharge(billingUrl: string, key: string): Promise<void> {
  try {
    await internalPost(billingUrl, `/internal/charges/${key}/refund`, {});
  } catch {
    // Billing is down: a leftover charge stays visible there, against this listing.
  }
}
