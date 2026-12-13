import { Migration20261213170000_listing_slots } from '../migrations/Migration20261213170000_listing_slots.js';
import { createOrm, type Orm } from '@hanu/service-kit';
import { Migration20261105130000_init } from '../migrations/Migration20261105130000_init.js';
import { Migration20261105130645_listing_schema } from '../migrations/Migration20261105130645_listing_schema.js';
import {
  Listing,
  ListingActivation,
  ListingEnquiry,
  ListingFlag,
  ListingMedia,
} from './modules/listings/index.js';

/** Every entity of this service. Used by the running service and by the migration CLI. */
export const ENTITIES = [Listing, ListingMedia, ListingActivation, ListingEnquiry, ListingFlag];

/** Every migration, oldest first. `orm.test.ts` fails if a file in `migrations/` is missing here. */
export const MIGRATIONS = [
  Migration20261105130000_init,
  Migration20261105130645_listing_schema,
  Migration20261213170000_listing_slots,
];

export async function createListingOrm(clientUrl: string, schema: string): Promise<Orm> {
  return await createOrm({ clientUrl, schema, entities: ENTITIES, migrations: MIGRATIONS });
}
