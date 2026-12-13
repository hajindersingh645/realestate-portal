import { loadConfig, type ServiceConfig } from '@hanu/service-kit';

export const config: ServiceConfig = loadConfig(process.env);
