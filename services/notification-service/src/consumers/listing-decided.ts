import type { EventEnvelope, ListingDecisionPayload } from '@hanu/contracts';
import type { Em } from '@hanu/service-kit';
import type { SmsProvider } from '../providers/sms-provider.js';
import { sendDecisionSms } from './decision-sms.js';

/** Texts the seller about a staff decision on their listing; template `listing.<status>`. */
export async function handleListingDecided(
  em: Em,
  sms: SmsProvider,
  locale: string,
  envelope: EventEnvelope<ListingDecisionPayload>,
): Promise<void> {
  const { sellerUserId, status, reason } = envelope.payload;
  await sendDecisionSms(
    em,
    sms,
    locale,
    envelope.eventId,
    sellerUserId,
    `listing.${status}`,
    reason,
  );
}
