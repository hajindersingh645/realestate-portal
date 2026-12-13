import { sql, type Actor, type Em } from '@hanu/service-kit';
import { http, HttpResponse } from 'msw/http';
import { randomUUID } from 'node:crypto';
import type { ListingInput, Seller } from '../modules/listings/index.js';

/** Test-only helpers shared by the listing-service integration tests. */
export const DB_URL =
  process.env.TEST_LISTING_DATABASE_URL ??
  'postgresql://svc_listing:svc_listing@localhost:5433/real_estate_test';
export const CATALOG = 'http://catalog.test';
export const IDENTITY = 'http://identity.test';
export const BILLING = 'http://billing.test';

/** What the fake billing-service answers, and what it was asked. Reset with `resetBilling`. */
export const billing = {
  subscribed: true,
  activeListings: 100,
  charge: 'applied' as 'applied' | 'declined' | 'down',
  charges: [] as string[],
  refunds: [] as string[],
};
export function resetBilling(): void {
  Object.assign(billing, {
    subscribed: true,
    activeListings: 100,
    charge: 'applied',
    charges: [],
    refunds: [],
  });
}
export const billingHandlers = [
  http.get(`${BILLING}/internal/entitlements/:id`, () =>
    HttpResponse.json({ subscribed: billing.subscribed, activeListings: billing.activeListings }),
  ),
  http.post(`${BILLING}/internal/charges`, async ({ request }) => {
    const { idempotencyKey } = (await request.json()) as { idempotencyKey: string };
    billing.charges.push(idempotencyKey);
    if (billing.charge === 'down') return new HttpResponse(null, { status: 503 });
    return HttpResponse.json({ status: billing.charge });
  }),
  http.post(`${BILLING}/internal/charges/:key/refund`, ({ params }) => {
    billing.refunds.push(String(params.key));
    return HttpResponse.json({ status: 'refunded' });
  }),
];

export const CITY = randomUUID();
export const LOCALITY = randomUUID();
export const OTHER_CITY = randomUUID();
export const FLAT = randomUUID();
export const PLOT = randomUUID();

const LOCATIONS = new Map<string, { id: string; type: string; cityId: string; isActive: boolean }>([
  [CITY, { id: CITY, type: 'city', cityId: CITY, isActive: true }],
  [LOCALITY, { id: LOCALITY, type: 'locality', cityId: CITY, isActive: true }],
  [OTHER_CITY, { id: OTHER_CITY, type: 'city', cityId: OTHER_CITY, isActive: true }],
]);
const TYPES = new Map<string, { id: string; kind: string; isActive: boolean }>([
  [FLAT, { id: FLAT, kind: 'flat', isActive: true }],
  [PLOT, { id: PLOT, kind: 'plot', isActive: true }],
]);

function ids(request: Request): string[] {
  return new URL(request.url).searchParams.get('ids')?.split(',') ?? [];
}

/** catalog's `/internal/*`, intercepted at the network layer. Marla is 225 sq ft here. */
export const catalogHandlers = [
  http.get(`${CATALOG}/internal/locations`, ({ request }) =>
    HttpResponse.json({ data: ids(request).flatMap((id) => LOCATIONS.get(id) ?? []) }),
  ),
  http.get(`${CATALOG}/internal/property-types`, ({ request }) =>
    HttpResponse.json({ data: ids(request).flatMap((id) => TYPES.get(id) ?? []) }),
  ),
  http.get(`${CATALOG}/internal/unit-conversions`, () =>
    HttpResponse.json({ data: [{ unitCode: 'marla', factor: 225 }] }),
  ),
];

export const deps = { catalogUrl: CATALOG, areaBaseUnit: 'sqft' };

export function actor(userId: string = randomUUID()): Actor {
  return { service: 'listing-service', userId, ip: '127.0.0.1' };
}

/** An approved professional account's member. */
export function pro(accountId: string = randomUUID(), accountStatus = 'approved'): Seller {
  return { userId: randomUUID(), accountId, accountStatus };
}

/** A private owner: no account. */
export function owner(userId: string = randomUUID()): Seller {
  return { userId };
}

export function listingInput(overrides: Partial<ListingInput> = {}): ListingInput {
  return {
    purpose: 'sale',
    propertyTypeId: FLAT,
    title: '3 BHK flat in Sector 70',
    description: 'Sunny corner flat on the 4th floor, near the market and the park.',
    price: '8500000000',
    cityId: CITY,
    localityId: LOCALITY,
    address: 'Tower B, Sector 70',
    bedrooms: 3,
    areaValue: '1650',
    areaUnit: 'sqft',
    attributes: { floor: 4, lift: true },
    amenities: ['lift', 'parking'],
    ...overrides,
  };
}

export async function truncateListing(em: Em): Promise<void> {
  await sql(
    em,
    `truncate listings, listing_media, listing_activations, listing_enquiries, listing_flags,
              outbox_events, inbox_events cascade`,
  );
  await sql(em, "delete from state_transitions where entity_type = 'listing'");
}
