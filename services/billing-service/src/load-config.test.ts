import { expect, test } from 'vitest';
import { loadBillingConfig } from './load-config.js';

const env = {
  SERVICE_NAME: 'billing-service',
  PORT: '3005',
  DATABASE_URL: 'postgresql://x',
  DB_SCHEMA: 'billing',
  RABBITMQ_URL: 'amqp://x',
  JWT_PUBLIC_KEY: 'k',
  PLATFORM_COUNTRY: 'IN',
  PLATFORM_CURRENCY: 'INR',
  PLATFORM_LOCALE: 'en-IN',
  PLATFORM_TIMEZONE: 'Asia/Kolkata',
  PLATFORM_AREA_BASE_UNIT: 'sqft',
  LEAD_INTERNAL_URL: 'http://localhost:3003/',
  IDENTITY_INTERNAL_URL: 'http://localhost:3001',
  BLOB_CONNECTION_STRING: 'UseDevelopmentStorage=true',
  BLOB_PRIVATE_CONTAINER: 'billing-private',
};
const keys = {
  RAZORPAY_KEY_ID: 'a',
  RAZORPAY_KEY_SECRET: 'b',
  RAZORPAY_WEBHOOK_SECRET: 'c',
};

test('loadBillingConfig, without Razorpay keys, starts with payments off', () => {
  const config = loadBillingConfig({ ...env, RAZORPAY_KEY_ID: '' });

  expect(config.razorpay).toBeUndefined();
  expect(config.leadInternalUrl).toBe('http://localhost:3003');
});

test('loadBillingConfig, with all three keys, reads them', () => {
  expect(loadBillingConfig({ ...env, ...keys }).razorpay).toEqual({
    keyId: 'a',
    keySecret: 'b',
    webhookSecret: 'c',
  });
});

test('loadBillingConfig, with only some keys or no lead url, refuses to start', () => {
  expect(() => loadBillingConfig({ ...env, RAZORPAY_KEY_ID: 'a' })).toThrow(/all of/);
  expect(() => loadBillingConfig({ ...env, LEAD_INTERNAL_URL: '' })).toThrow(/LEAD_INTERNAL_URL/);
  expect(() => loadBillingConfig({ ...env, BLOB_PRIVATE_CONTAINER: '' })).toThrow(/BLOB_/);
});
