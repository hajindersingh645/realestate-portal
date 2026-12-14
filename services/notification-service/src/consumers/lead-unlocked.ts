import type { EventEnvelope, LeadUnlockedPayload } from '@hanu/contracts';
import type { Em } from '@hanu/service-kit';
import type { SmsProvider } from '../providers/sms-provider.js';
import { sendDecisionSms } from './decision-sms.js';

/** Tells the buyer which professional now has their contact; template `lead.unlocked`. */
export async function handleLeadUnlocked(
  em: Em,
  sms: SmsProvider,
  locale: string,
  envelope: EventEnvelope<LeadUnlockedPayload>,
): Promise<void> {
  const { buyerUserId, professionalName } = envelope.payload;
  await sendDecisionSms(em, sms, locale, envelope.eventId, buyerUserId, 'lead.unlocked', null, [
    ['name', professionalName],
  ]);
}
