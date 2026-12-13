import {
  EXCHANGES,
  ROUTING_KEYS,
  type OrderPaidPayload,
  type UserContactPayload,
} from '@hanu/contracts';
import { createOutboxRelay, subscribe, type Orm, type RabbitConnection } from '@hanu/service-kit';
import { publishPaidRequirement, updateBuyerContact } from './modules/moderation/index.js';

/** Outbox relay, buyers' contacts kept current from identity, and paid posting fees. */
export async function startMessaging(deps: {
  orm: Orm;
  connection: RabbitConnection;
  serviceName: string;
  onError?: (error: unknown) => void;
}) {
  const relay = createOutboxRelay({
    orm: deps.orm,
    connection: deps.connection,
    onError: deps.onError,
  });
  const contacts = await subscribe<UserContactPayload>({
    orm: deps.orm,
    connection: deps.connection,
    queue: 'lead-service.user.contact.changed',
    exchange: EXCHANGES.identity,
    keys: [ROUTING_KEYS.userContactChanged],
    handler: async (envelope, em) => {
      await updateBuyerContact(em, envelope.payload);
    },
    ...(deps.onError === undefined ? {} : { onError: deps.onError }),
  });
  const fees = await subscribe<OrderPaidPayload>({
    orm: deps.orm,
    connection: deps.connection,
    queue: 'lead-service.order.paid',
    exchange: EXCHANGES.billing,
    keys: [ROUTING_KEYS.orderPaid],
    handler: async (envelope, em) => {
      await publishPaidRequirement(em, deps.serviceName, envelope.payload);
    },
    ...(deps.onError === undefined ? {} : { onError: deps.onError }),
  });
  return {
    relay,
    async stop(): Promise<void> {
      await contacts.close();
      await fees.close();
      await relay.stop();
    },
  };
}
