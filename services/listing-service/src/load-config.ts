import { loadConfig, type BlobConfig, type ServiceConfig } from '@hanu/service-kit';

export interface ListingConfig extends ServiceConfig {
  /** identity-service inside the network, for `/internal/*` (account names, user contacts). */
  identityInternalUrl: string;
  /** catalog-service inside the network, for `/internal/*` (locations, types, unit conversions). */
  catalogInternalUrl: string;
  /** billing-service inside the network: entitlements and listing charges. */
  billingInternalUrl: string;
  blob: BlobConfig;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  // eslint-disable-next-line security/detect-object-injection -- fixed names from this file
  const value = env[name]?.trim() ?? '';
  if (value === '') throw new Error(`Missing environment variables: ${name}`);
  return value;
}

const url = (env: NodeJS.ProcessEnv, name: string) => required(env, name).replace(/\/+$/, '');

export function loadListingConfig(env: NodeJS.ProcessEnv): ListingConfig {
  return {
    ...loadConfig(env),
    identityInternalUrl: url(env, 'IDENTITY_INTERNAL_URL'),
    catalogInternalUrl: url(env, 'CATALOG_INTERNAL_URL'),
    billingInternalUrl: url(env, 'BILLING_INTERNAL_URL'),
    blob: {
      connectionString: required(env, 'BLOB_CONNECTION_STRING'),
      privateContainer: required(env, 'BLOB_PRIVATE_CONTAINER'),
      publicContainer: required(env, 'BLOB_PUBLIC_CONTAINER'),
    },
  };
}
