import { config } from './config.js';
import { createBillingOrm } from './orm.js';
import { runSeed } from './seed/run-seed.js';

const orm = await createBillingOrm(config.databaseUrl, config.dbSchema);
const result = await orm.em.fork().transactional(runSeed);
await orm.close();
process.stdout.write(`billing-service: seed inserted ${JSON.stringify(result)}\n`);
