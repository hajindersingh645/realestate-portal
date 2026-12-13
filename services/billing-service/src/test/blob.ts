import type { BlobStore } from '@hanu/service-kit';
import { Readable } from 'node:stream';

/** Test-only: an in-memory private container. */
export function fakeBlob() {
  const files = new Map<string, Buffer>();
  const blob = {
    put: (name: string, bytes: Buffer) => {
      files.set(name, bytes);
      return Promise.resolve();
    },
    read: (name: string) => Promise.resolve(Readable.from([files.get(name) ?? Buffer.alloc(0)])),
  } as unknown as BlobStore;
  return { blob, files };
}
