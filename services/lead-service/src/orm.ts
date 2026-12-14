import { Migration20261213160000_requirement_order } from '../migrations/Migration20261213160000_requirement_order.js';
import { Migration20261213140000_lead_pipeline } from '../migrations/Migration20261213140000_lead_pipeline.js';
import { LeadDispute, LeadDisputeEntry } from './modules/disputes/disputes.entities.js';
import { Migration20261214100000_lead_disputes } from '../migrations/Migration20261214100000_lead_disputes.js';
import { LeadNote, LeadStageEvent } from './modules/pipeline/pipeline.entities.js';
import { createOrm, type Orm } from '@hanu/service-kit';
import { Migration20261105110000_init } from '../migrations/Migration20261105110000_init.js';
import { Migration20261105112501_lead_schema } from '../migrations/Migration20261105112501_lead_schema.js';
import { Migration20261213130000_unlock_charges } from '../migrations/Migration20261213130000_unlock_charges.js';
import {
  BuyerContact,
  LeadUnlock,
  Requirement,
  RequirementLocation,
} from './modules/requirements/index.js';

/** Every entity of this service. Used by the running service and by the migration CLI. */
export const ENTITIES = [
  Requirement,
  RequirementLocation,
  LeadUnlock,
  BuyerContact,
  LeadStageEvent,
  LeadNote,
  LeadDispute,
  LeadDisputeEntry,
];

/** Every migration, oldest first. `orm.test.ts` fails if a file in `migrations/` is missing here. */
export const MIGRATIONS = [
  Migration20261105110000_init,
  Migration20261105112501_lead_schema,
  Migration20261213130000_unlock_charges,
  Migration20261213140000_lead_pipeline,
  Migration20261213160000_requirement_order,
  Migration20261214100000_lead_disputes,
];

export async function createLeadOrm(clientUrl: string, schema: string): Promise<Orm> {
  return await createOrm({ clientUrl, schema, entities: ENTITIES, migrations: MIGRATIONS });
}
