import { loadListingConfig, type ListingConfig } from './load-config.js';

export const config: ListingConfig = loadListingConfig(process.env);
