import { loadConfig, type BlobConfig, type ServiceConfig } from '@hanu/service-kit';

export interface IdentityConfig extends ServiceConfig {
  /** Signs access tokens. Only identity-service holds it. */
  jwtPrivateKey: string;
  /** HMAC key for OTP codes; a bare hash of six digits is reversed in milliseconds. */
  otpSecret: string;
  /** Base URL of the admin app; staff setup links point at its `/setup` page. */
  adminUrl: string;
  /** catalog-service inside the network, for `/internal/*` questions (not through the gateway). */
  catalogInternalUrl: string;
  /** Professional logos: private uploads, public copies while the account is approved. */
  blob: BlobConfig;
}

export function loadIdentityConfig(env: NodeJS.ProcessEnv): IdentityConfig {
  const base = loadConfig(env);
  const jwtPrivateKey = env.JWT_PRIVATE_KEY?.trim() ?? '';
  const otpSecret = env.OTP_SECRET?.trim() ?? '';
  if (jwtPrivateKey === '') throw new Error('Missing environment variables: JWT_PRIVATE_KEY');
  const adminUrl = env.ADMIN_URL?.trim() ?? '';
  if (adminUrl === '') throw new Error('Missing environment variables: ADMIN_URL');
  const catalogInternalUrl = env.CATALOG_INTERNAL_URL?.trim().replace(/\/+$/, '') ?? '';
  if (catalogInternalUrl === '')
    throw new Error('Missing environment variables: CATALOG_INTERNAL_URL');
  const blob = {
    connectionString: env.BLOB_CONNECTION_STRING?.trim() ?? '',
    privateContainer: env.BLOB_PRIVATE_CONTAINER?.trim() ?? '',
    publicContainer: env.BLOB_PUBLIC_CONTAINER?.trim() ?? '',
  };
  if (Object.values(blob).includes(''))
    throw new Error(
      'Missing environment variables: BLOB_CONNECTION_STRING, BLOB_PRIVATE_CONTAINER, BLOB_PUBLIC_CONTAINER',
    );
  if (otpSecret.length < 32) throw new Error('OTP_SECRET must be at least 32 characters');
  return {
    ...base,
    jwtPrivateKey: jwtPrivateKey.replaceAll('\\n', '\n'),
    otpSecret,
    adminUrl,
    catalogInternalUrl,
    blob,
  };
}
