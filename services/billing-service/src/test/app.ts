import type { Orm } from '@hanu/service-kit';
import { createTestKeys, signTestToken } from '@hanu/service-kit/testing';
import { buildApp } from '../app.js';
import { fakeBlob } from './blob.js';
import type { BillingConfig } from '../load-config.js';

/** A billing app for route tests: test keys, no database (services are mocked). */
export async function testApp(perms: string[] = [], claims: Record<string, unknown> = {}) {
  const keys = createTestKeys();
  const config = {
    serviceName: 'billing-service',
    logLevel: 'silent',
    jwtPublicKey: keys.publicKeyPem,
    platform: {
      country: 'IN',
      currency: 'INR',
      locale: 'en-IN',
      timezone: 'Asia/Kolkata',
      areaBaseUnit: 'sqft',
    },
    leadInternalUrl: 'http://lead.test',
    identityInternalUrl: 'http://identity.test',
  } as BillingConfig;
  const em = { transactional: (fn: (tx: unknown) => unknown) => fn({}) };
  const orm = { em: { fork: () => em } } as unknown as Orm;
  const token = await signTestToken(keys.privateKey, { sub: 'u1', perms, ...claims });
  return {
    app: buildApp({ orm, config, blob: fakeBlob().blob }),
    headers: { authorization: `Bearer ${token}` },
  };
}
