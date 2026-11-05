import { EXCHANGES, ROUTING_KEYS } from '@hanu/contracts';
import {
  createOutboxRelay,
  subscribe,
  type BlobStore,
  type Orm,
  type RabbitConnection,
} from '@hanu/service-kit';
import { handleMediaUploaded } from './modules/media/index.js';

/** Outbox relay, and the consumers of this service's own events. */
export async function startMessaging(deps: {
  orm: Orm;
  connection: RabbitConnection;
  blob: BlobStore;
  onError?: (error: unknown) => void;
}) {
  const relay = createOutboxRelay({
    orm: deps.orm,
    connection: deps.connection,
    onError: deps.onError,
  });
  const uploads = await subscribe<{ mediaId: string; listingId: string }>({
    orm: deps.orm,
    connection: deps.connection,
    queue: `listing-service.${ROUTING_KEYS.listingMediaUploaded}`,
    exchange: EXCHANGES.listing,
    keys: [ROUTING_KEYS.listingMediaUploaded],
    handler: async (envelope, em) => {
      await handleMediaUploaded(em, deps.blob, envelope);
    },
    ...(deps.onError === undefined ? {} : { onError: deps.onError }),
  });
  return {
    relay,
    async stop(): Promise<void> {
      await uploads.close();
      await relay.stop();
    },
  };
}
