import { Migration20261214120000_stage_rewards } from '../migrations/Migration20261214120000_stage_rewards.js';
import { Migration20261213180000_mandates } from '../migrations/Migration20261213180000_mandates.js';
import { PaymentMandate } from './modules/mandates/index.js';
import { createOrm, type Orm } from '@hanu/service-kit';
import { Migration20261213100000_init } from '../migrations/Migration20261213100000_init.js';
import { Migration20261213110000_billing_schema } from '../migrations/Migration20261213110000_billing_schema.js';
import { Migration20261213120000_invoice_immutable } from '../migrations/Migration20261213120000_invoice_immutable.js';
import { Plan, PlanPrice, PointPack } from './modules/catalogue/catalogue.entities.js';
import { Invoice, InvoiceCounter } from './modules/invoices/invoices.entities.js';
import { Order, Payment, WebhookEvent } from './modules/orders/orders.entities.js';
import { Charge, PointLedger, PointLot, Subscription } from './modules/wallet/wallet.entities.js';

/** Every entity of this service. Used by the running service and by the migration CLI. */
export const ENTITIES = [
  Plan,
  PlanPrice,
  PointPack,
  Subscription,
  PaymentMandate,
  PointLot,
  PointLedger,
  Charge,
  Order,
  Payment,
  WebhookEvent,
  Invoice,
  InvoiceCounter,
];

/** Every migration, oldest first. `orm.test.ts` fails if a file in `migrations/` is missing here. */
export const MIGRATIONS = [
  Migration20261213100000_init,
  Migration20261213110000_billing_schema,
  Migration20261213120000_invoice_immutable,
  Migration20261213180000_mandates,
  Migration20261214120000_stage_rewards,
];

export async function createBillingOrm(clientUrl: string, schema: string): Promise<Orm> {
  return await createOrm({ clientUrl, schema, entities: ENTITIES, migrations: MIGRATIONS });
}
