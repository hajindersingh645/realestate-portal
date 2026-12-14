import { loadBillingConfig, type BillingConfig } from './load-config.js';

export const config: BillingConfig = loadBillingConfig(process.env);
