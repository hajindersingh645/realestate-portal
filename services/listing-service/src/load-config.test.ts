import { expect, test } from 'vitest';
import { loadListingConfig } from './load-config.js';

const full = {
  NODE_ENV: 'test',
  SERVICE_NAME: 'listing-service',
  PORT: '3004',
  DATABASE_URL: 'postgresql://u:p@localhost:5433/db',
  DB_SCHEMA: 'listing',
  RABBITMQ_URL: 'amqp://localhost',
  JWT_PUBLIC_KEY: 'key',
  PLATFORM_COUNTRY: 'IN',
  PLATFORM_CURRENCY: 'INR',
  PLATFORM_LOCALE: 'en-IN',
  PLATFORM_TIMEZONE: 'Asia/Kolkata',
  PLATFORM_AREA_BASE_UNIT: 'sqft',
  IDENTITY_INTERNAL_URL: 'http://localhost:3001/',
  CATALOG_INTERNAL_URL: 'http://localhost:3002',
  BILLING_INTERNAL_URL: 'http://localhost:3005',
  BLOB_CONNECTION_STRING: 'UseDevelopmentStorage=true',
  BLOB_PRIVATE_CONTAINER: 'listing-private',
  BLOB_PUBLIC_CONTAINER: 'listing-public',
};

test('loadListingConfig, when every variable is set, returns the internal URLs without a trailing slash', () => {
  const config = loadListingConfig(full);

  expect(config.identityInternalUrl).toBe('http://localhost:3001');
  expect(config.catalogInternalUrl).toBe('http://localhost:3002');
  expect(config.billingInternalUrl).toBe('http://localhost:3005');
});

test('loadListingConfig, without IDENTITY_INTERNAL_URL, throws naming it', () => {
  expect(() => loadListingConfig({ ...full, IDENTITY_INTERNAL_URL: ' ' })).toThrow(
    'Missing environment variables: IDENTITY_INTERNAL_URL',
  );
});

test('loadListingConfig, without BLOB_PUBLIC_CONTAINER, throws naming it', () => {
  expect(() => loadListingConfig({ ...full, BLOB_PUBLIC_CONTAINER: '' })).toThrow(
    'Missing environment variables: BLOB_PUBLIC_CONTAINER',
  );
});
