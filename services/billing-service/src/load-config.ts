import { loadConfig, type ServiceConfig } from '@hanu/service-kit';

export interface RazorpayKeys {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

export interface BillingConfig extends ServiceConfig {
  /** lead-service inside the network, for `/internal/requirements/:id`. */
  leadInternalUrl: string;
  /** Absent until the gateway account exists: ordering then answers PAYMENTS_UNAVAILABLE. */
  razorpay?: RazorpayKeys;
}

export function loadBillingConfig(env: NodeJS.ProcessEnv): BillingConfig {
  const read = (value: string | undefined): string => value?.trim() ?? '';
  const leadInternalUrl = read(env.LEAD_INTERNAL_URL).replace(/\/+$/, '');
  if (leadInternalUrl === '') throw new Error('Missing environment variables: LEAD_INTERNAL_URL');
  const keys = {
    keyId: read(env.RAZORPAY_KEY_ID),
    keySecret: read(env.RAZORPAY_KEY_SECRET),
    webhookSecret: read(env.RAZORPAY_WEBHOOK_SECRET),
  };
  const set = Object.values(keys).filter((value) => value !== '').length;
  if (set !== 0 && set !== 3) {
    throw new Error(
      'Set all of RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET, or none',
    );
  }
  return { ...loadConfig(env), leadInternalUrl, ...(set === 3 ? { razorpay: keys } : {}) };
}
