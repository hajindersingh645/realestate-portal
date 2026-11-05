import { createBlobStore, NotFoundError, sql, ValidationError, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createIdentityOrm } from '../../orm.js';
import { syncPermissions } from '../../permissions-sync.js';
import { seedAccount, seedUser } from './accounts.fixture.js';
import { decideAccount } from './account-review.service.js';
import { getMyAccount } from './accounts.service.js';
import { putLogo, reconcileLogos, removeLogo, syncLogo } from './logo.service.js';
import { getProfessional } from './professionals.service.js';

const DB_URL =
  process.env.TEST_IDENTITY_DATABASE_URL ??
  'postgresql://svc_identity:svc_identity@localhost:5433/real_estate_test';
const blob = createBlobStore({
  connectionString:
    process.env.TEST_BLOB_CONNECTION_STRING ??
    'DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://127.0.0.1:10000/devstoreaccount1;',
  privateContainer: 'test-identity-private',
  publicContainer: 'test-identity-public',
});
const png = () =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from(randomUUID()),
  ]);
const reachable = async (url: string) => (await fetch(url)).ok;

let orm: Orm;
let staff: { service: string; userId: string; ip: string };

beforeAll(async () => {
  await blob.ensureContainers();
  orm = await createIdentityOrm(DB_URL, 'identity');
  await orm.migrator.up();
  await orm.em.fork().transactional((em) => syncPermissions(em));
});

beforeEach(async () => {
  await sql(
    orm.em.fork(),
    `truncate account_transitions, account_locations, account_members, accounts,
              users, sessions, outbox_events cascade`,
  );
  staff = {
    service: 'identity-service',
    userId: await seedUser(orm.em.fork(), 'staff'),
    ip: '127.0.0.1',
  };
});

afterAll(async () => {
  await orm.close();
});

async function decide(accountId: string, action: 'approve' | 'suspend'): Promise<void> {
  await decideAccount(
    orm.em.fork(),
    staff,
    accountId,
    action,
    action === 'approve' ? undefined : 'Spam',
  );
  await syncLogo(orm.em.fork(), blob, accountId);
}

test('putLogo, for a pending account, stores it privately and gives no public URL', async () => {
  const { ownerId } = await seedAccount(orm.em.fork());

  const saved = await putLogo(orm.em.fork(), blob, ownerId, png());

  expect(saved.logoUrl).toBeNull();
  expect((await getMyAccount(orm.em.fork(), ownerId)).logoUrl).toBeNull();
});

test('approve, for an account with a logo, publishes it; suspend removes the public copy', async () => {
  const { accountId, ownerId, slug } = await seedAccount(orm.em.fork());
  await putLogo(orm.em.fork(), blob, ownerId, png());

  await decide(accountId, 'approve');
  const url = (await getProfessional(orm.em.fork(), slug)).logoUrl ?? '';
  expect(url).toContain('test-identity-public');
  expect(await reachable(url)).toBe(true);
  await decide(accountId, 'suspend');

  expect((await getMyAccount(orm.em.fork(), ownerId)).logoUrl).toBeNull();
  expect(await reachable(url)).toBe(false);
});

test('putLogo, on an approved account, replaces the public copy; removeLogo deletes it', async () => {
  const { ownerId, slug } = await seedAccount(orm.em.fork(), { status: 'approved' });
  const first = (await putLogo(orm.em.fork(), blob, ownerId, png())).logoUrl ?? '';

  const second = (await putLogo(orm.em.fork(), blob, ownerId, png())).logoUrl ?? '';
  expect(second).not.toBe(first);
  expect(await reachable(first)).toBe(false);
  await removeLogo(orm.em.fork(), blob, ownerId);

  expect((await getProfessional(orm.em.fork(), slug)).logoUrl).toBeNull();
  expect(await reachable(second)).toBe(false);
});

test('putLogo, with a file that is not an image, throws ValidationError; without an account, NotFoundError', async () => {
  const { ownerId } = await seedAccount(orm.em.fork());
  const buyer = await seedUser(orm.em.fork(), 'buyer');

  await expect(putLogo(orm.em.fork(), blob, ownerId, Buffer.from('hello'))).rejects.toBeInstanceOf(
    ValidationError,
  );
  await expect(putLogo(orm.em.fork(), blob, buyer, png())).rejects.toBeInstanceOf(NotFoundError);
});

test('reconcileLogos, for an approved account whose copy was missed, publishes it once', async () => {
  const { accountId, ownerId } = await seedAccount(orm.em.fork());
  await putLogo(orm.em.fork(), blob, ownerId, png());
  await sql(orm.em.fork(), `update accounts set status = 'approved' where id = ?`, [accountId]);

  expect(await reconcileLogos(orm.em.fork(), blob)).toBe(1);
  expect(await reconcileLogos(orm.em.fork(), blob)).toBe(0);
  expect((await getMyAccount(orm.em.fork(), ownerId)).logoUrl).toContain('test-identity-public');
});
