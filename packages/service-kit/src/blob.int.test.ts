import { randomUUID } from 'node:crypto';
import { beforeAll, expect, test } from 'vitest';
import { createBlobStore, sniffImage } from './blob.js';

// Azurite's published development account (not a secret).
const AZURITE =
  process.env.TEST_BLOB_CONNECTION_STRING ??
  'DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://127.0.0.1:10000/devstoreaccount1;';
const store = createBlobStore({
  connectionString: AZURITE,
  privateContainer: 'test-private',
  publicContainer: 'test-public',
});
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

beforeAll(async () => {
  await store.ensureContainers();
});

async function text(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks);
}

test('put then read, for a private blob, returns the same bytes and has no anonymous URL', async () => {
  const name = `t/${randomUUID()}.jpg`;

  await store.put(name, JPEG, 'image/jpeg');

  expect(await text(await store.read(name))).toEqual(JPEG);
  const anonymous = await fetch(store.publicUrl(name).replace('test-public', 'test-private'));
  expect(anonymous.ok).toBe(false);
});

test('publish then unpublish, for a private blob, makes a public copy and then removes it', async () => {
  const name = `t/${randomUUID()}.jpg`;
  await store.put(name, JPEG, 'image/jpeg');

  const published = await store.publish(name);
  const live = await fetch(store.publicUrl(published));
  await store.unpublish(published);
  const gone = await fetch(store.publicUrl(published));

  expect(live.status).toBe(200);
  expect(Buffer.from(await live.arrayBuffer())).toEqual(JPEG);
  expect(gone.status).toBe(404);
  await store.unpublish(published); // twice is fine
});

test('sniffImage, for bytes whatever the name, returns the real type or null', () => {
  expect(sniffImage(JPEG)).toBe('image/jpeg');
  expect(sniffImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe(
    'image/png',
  );
  expect(sniffImage(Buffer.from('RIFF0000WEBPVP8 '))).toBe('image/webp');
  expect(sniffImage(Buffer.from('hello, not an image'))).toBeNull();
});
