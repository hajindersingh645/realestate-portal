import { createOrm, type Orm } from '@hanu/service-kit';
import { Migration20261009000000_init } from '../migrations/Migration20261009000000_init.js';
import { Migration20261103123109_add_lookups } from '../migrations/Migration20261103123109_add_lookups.js';
import { Migration20261103123301_add_property_types } from '../migrations/Migration20261103123301_add_property_types.js';
import { Migration20261103123443_add_locations } from '../migrations/Migration20261103123443_add_locations.js';
import { Migration20261103123652_add_unit_conversions } from '../migrations/Migration20261103123652_add_unit_conversions.js';
import { Migration20261103124012_drop_demo } from '../migrations/Migration20261103124012_drop_demo.js';
import { Migration20261103160000_runtime_role } from '../migrations/Migration20261103160000_runtime_role.js';
import { Migration20261105065028_content_blocks } from '../migrations/Migration20261105065028_content_blocks.js';
import { Migration20261208140316_location_pages } from '../migrations/Migration20261208140316_location_pages.js';
import { Category } from './modules/categories/index.js';
import { ContentBlock } from './modules/content-blocks/index.js';
import { Location } from './modules/locations/index.js';
import { Lookup } from './modules/lookups/index.js';
import { SeoPage, SlugAlias } from './modules/pages/index.js';
import { PropertyType } from './modules/property-types/index.js';
import { UnitConversion } from './modules/unit-conversions/index.js';

/** Every entity of this service. Used by the running service and by the migration CLI. */
export const ENTITIES = [
  Lookup,
  PropertyType,
  Location,
  UnitConversion,
  ContentBlock,
  Category,
  SeoPage,
  SlugAlias,
];

/** Every migration, oldest first. `orm.test.ts` fails if a file in `migrations/` is missing here. */
export const MIGRATIONS = [
  Migration20261009000000_init,
  Migration20261103123109_add_lookups,
  Migration20261103123301_add_property_types,
  Migration20261103123443_add_locations,
  Migration20261103123652_add_unit_conversions,
  Migration20261103124012_drop_demo,
  Migration20261103160000_runtime_role,
  Migration20261105065028_content_blocks,
  Migration20261208140316_location_pages,
];

export async function createCatalogOrm(clientUrl: string, schema: string): Promise<Orm> {
  return await createOrm({ clientUrl, schema, entities: ENTITIES, migrations: MIGRATIONS });
}
