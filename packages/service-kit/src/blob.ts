import { BlobServiceClient, type ContainerClient } from '@azure/storage-blob';
import type { Readable } from 'node:stream';

export interface BlobConfig {
  connectionString: string;
  privateContainer: string;
  publicContainer: string;
}

/**
 * Uploads land in the private container; only `publish` makes a public copy (server-side copy),
 * and `unpublish` deletes it. Nothing private is ever reachable by URL.
 */
export interface BlobStore {
  ensureContainers(): Promise<void>;
  put(name: string, bytes: Buffer, contentType: string): Promise<void>;
  read(name: string): Promise<Readable>;
  publish(name: string): Promise<string>;
  unpublish(publicName: string): Promise<void>;
  remove(name: string): Promise<void>;
  publicUrl(publicName: string): string;
}

export function createBlobStore(config: BlobConfig): BlobStore {
  const service = BlobServiceClient.fromConnectionString(config.connectionString);
  const privateC: ContainerClient = service.getContainerClient(config.privateContainer);
  const publicC: ContainerClient = service.getContainerClient(config.publicContainer);
  return {
    async ensureContainers() {
      await privateC.createIfNotExists();
      await publicC.createIfNotExists({ access: 'blob' });
    },
    async put(name, bytes, contentType) {
      await privateC
        .getBlockBlobClient(name)
        .uploadData(bytes, { blobHTTPHeaders: { blobContentType: contentType } });
    },
    async read(name) {
      const { readableStreamBody } = await privateC.getBlobClient(name).download();
      if (readableStreamBody === undefined) throw new Error(`Blob ${name} has no body`);
      return readableStreamBody as Readable;
    },
    async publish(name) {
      // Same account, so the shared key authorises reading the private source.
      const poller = await publicC
        .getBlobClient(name)
        .beginCopyFromURL(privateC.getBlobClient(name).url);
      await poller.pollUntilDone();
      return name;
    },
    async unpublish(publicName) {
      await publicC.getBlobClient(publicName).deleteIfExists();
    },
    async remove(name) {
      await privateC.getBlobClient(name).deleteIfExists();
    },
    publicUrl(publicName) {
      return publicC.getBlobClient(publicName).url;
    },
  };
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The image type by its first bytes, whatever the file name or header says; `null` if not one. */
export function sniffImage(bytes: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.subarray(0, 8).equals(PNG)) return 'image/png';
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}
