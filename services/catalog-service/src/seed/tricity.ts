/** Launch master data for the Chandigarh Tricity. Loaded by `run-seed.ts`; safe to load repeatedly. */

export interface SeedLocality {
  name: string;
  slug: string;
}

export interface SeedCity {
  name: string;
  slug: string;
  sort: number;
  /** Starter set only. The full list is added through the admin routes. */
  localities: SeedLocality[];
}

export interface SeedState {
  name: string;
  slug: string;
  code: string;
  cities: SeedCity[];
}

export interface SeedPropertyType {
  slug: string;
  name: string;
  kind: 'flat' | 'house' | 'plot' | 'commercial';
  sort: number;
  parent?: string;
}

export interface SeedLookup {
  group: string;
  code: string;
  label: string;
  sort: number;
  meta?: Record<string, unknown>;
}

export interface SeedConversion {
  /** `code` of a lookup in the `area_unit` group. */
  unit: string;
  /** Base unit is sq ft (PLATFORM_AREA_BASE_UNIT). */
  factor: number;
}

function numbered(group: string, items: [code: string, label: string][]): SeedLookup[] {
  return items.map(([code, label], index) => ({ group, code, label, sort: index + 1 }));
}

/** §7.6: `refund` refunds this professional; `markFake` also refunds everyone who unlocked it. */
function outcomes(items: [code: string, label: string, refund: boolean, markFake: boolean][]) {
  return items.map(([code, label, refund, markFake], index) => ({
    group: 'dispute_outcome',
    code,
    label,
    sort: index + 1,
    meta: { refund, markFake },
  }));
}

interface SeedCategory {
  kind: 'property' | 'directory';
  urlPrefix: string;
  name: string;
  purpose?: 'sale' | 'rent';
  propertyKind?: 'flat' | 'house' | 'plot' | 'commercial';
  accountType?: 'agent' | 'consultant' | 'agency';
}

export const TRICITY_SEED = {
  states: [
    {
      name: 'Chandigarh',
      slug: 'chandigarh-ut',
      code: 'CH',
      cities: [
        {
          name: 'Chandigarh',
          slug: 'chandigarh',
          sort: 1,
          localities: [
            { name: 'Sector 17', slug: 'sector-17' },
            { name: 'Sector 35', slug: 'sector-35' },
          ],
        },
      ],
    },
    {
      name: 'Punjab',
      slug: 'punjab',
      code: 'PB',
      cities: [
        {
          name: 'Mohali',
          slug: 'mohali',
          sort: 2,
          localities: [
            { name: 'Sector 70', slug: 'sector-70' },
            { name: 'Aerocity', slug: 'aerocity' },
          ],
        },
        {
          name: 'Zirakpur',
          slug: 'zirakpur',
          sort: 4,
          localities: [
            { name: 'VIP Road', slug: 'vip-road' },
            { name: 'Patiala Road', slug: 'patiala-road' },
          ],
        },
        {
          name: 'Kharar',
          slug: 'kharar',
          sort: 5,
          localities: [{ name: 'Sunny Enclave', slug: 'sunny-enclave' }],
        },
        { name: 'Dera Bassi', slug: 'dera-bassi', sort: 6, localities: [] },
      ],
    },
    {
      name: 'Haryana',
      slug: 'haryana',
      code: 'HR',
      cities: [
        {
          name: 'Panchkula',
          slug: 'panchkula',
          sort: 3,
          localities: [
            { name: 'Sector 20', slug: 'sector-20' },
            { name: 'Sector 5', slug: 'sector-5' },
          ],
        },
      ],
    },
  ] satisfies SeedState[],

  propertyTypes: [
    { slug: 'flat', name: 'Flat', kind: 'flat', sort: 1 },
    { slug: 'independent-floor', name: 'Independent floor', kind: 'flat', sort: 2 },
    { slug: 'house', name: 'House / Kothi', kind: 'house', sort: 3 },
    { slug: 'plot', name: 'Plot', kind: 'plot', sort: 4 },
    { slug: 'commercial', name: 'Commercial', kind: 'commercial', sort: 5 },
    { slug: 'shop', name: 'Shop', kind: 'commercial', sort: 1, parent: 'commercial' },
    { slug: 'office', name: 'Office', kind: 'commercial', sort: 2, parent: 'commercial' },
    { slug: 'sco', name: 'SCO', kind: 'commercial', sort: 3, parent: 'commercial' },
  ] satisfies SeedPropertyType[],

  lookups: [
    ...numbered('bhk', [
      ['1_bhk', '1 BHK'],
      ['2_bhk', '2 BHK'],
      ['3_bhk', '3 BHK'],
      ['4_bhk', '4 BHK'],
      ['5_bhk_plus', '5+ BHK'],
    ]),
    ...numbered('building_type', [
      ['high_rise', 'High-rise'],
      ['s_plus_3', 'S+3'],
      ['s_plus_4', 'S+4'],
    ]),
    ...numbered('plot_size', [
      ['100_sq_yd', '100 sq yd'],
      ['150_sq_yd', '150 sq yd'],
      ['200_sq_yd', '200 sq yd'],
      ['250_sq_yd', '250 sq yd'],
      ['500_sq_yd', '500 sq yd'],
    ]),
    ...numbered('furnishing', [
      ['unfurnished', 'Unfurnished'],
      ['semi_furnished', 'Semi-furnished'],
      ['fully_furnished', 'Fully furnished'],
    ]),
    ...numbered('facing', [
      ['north', 'North'],
      ['east', 'East'],
      ['south', 'South'],
      ['west', 'West'],
      ['north_east', 'North-East'],
      ['north_west', 'North-West'],
      ['south_east', 'South-East'],
      ['south_west', 'South-West'],
    ]),
    ...numbered('possession', [
      ['ready_to_move', 'Ready to move'],
      ['under_construction', 'Under construction'],
      ['any', 'Any'],
    ]),
    ...numbered('timeline', [
      ['immediately', 'Immediately'],
      ['within_3_months', 'Within 3 months'],
      ['3_6_months', '3–6 months'],
      ['6_plus_months', '6+ months'],
    ]),
    ...numbered('lost_reason', [
      ['not_reachable', 'Could not reach the buyer'],
      ['budget_mismatch', 'Budget did not match'],
      ['no_suitable_property', 'No suitable property'],
      ['bought_elsewhere', 'Bought or rented elsewhere'],
      ['not_interested', 'No longer interested'],
      ['other', 'Other'],
    ]),
    ...numbered('dispute_reason', [
      ['wrong_number', 'Wrong or dead phone number'],
      ['buyer_denies_posting', 'Buyer says they did not post it'],
      ['not_reachable', 'Buyer never answers'],
      ['already_bought', 'Buyer had already bought or rented'],
      ['other', 'Other'],
    ]),
    ...numbered('dispute_action', [
      ['called_buyer', 'Called the buyer'],
      ['no_answer', 'No answer'],
      ['buyer_confirmed', 'Buyer confirmed the requirement'],
      ['buyer_denied', 'Buyer denied posting it'],
      ['note', 'Note'],
    ]),
    ...outcomes([
      ['wrong_number', 'Wrong or dead phone number', true, true],
      ['buyer_denies_posting', 'Buyer denies posting', true, true],
      ['bought_before_unlock', 'Buyer already bought before the unlock', true, false],
      [
        'dealer_outside_portal',
        'Buyer chose a dealer outside the portal after contact',
        false,
        false,
      ],
      ['not_ready', 'Buyer not ready yet', false, false],
      ['genuine', 'Buyer reachable and genuine', false, false],
    ]),
    ...numbered('area_unit', [
      ['sqft', 'sq ft'],
      ['sq_yd', 'sq yd'],
      ['marla', 'Marla'],
      ['kanal', 'Kanal'],
    ]),
    ...numbered('amenity', [
      ['lift', 'Lift'],
      ['parking', 'Parking'],
      ['power_backup', 'Power backup'],
      ['security', '24×7 security'],
      ['park', 'Park'],
      ['gym', 'Gym'],
      ['club_house', 'Club house'],
    ]),
  ] satisfies SeedLookup[],

  /** Defaults. Tricity convention: 1 marla = 25 sq yd, 1 kanal = 500 sq yd (decision D1). */
  unitConversions: [
    { unit: 'sqft', factor: 1 },
    { unit: 'sq_yd', factor: 9 },
    { unit: 'marla', factor: 225 },
    { unit: 'kanal', factor: 4500 },
  ] satisfies SeedConversion[],
  /** Location page families. Staff rename or retire them in the admin; the seed never changes them. */
  categories: [
    {
      kind: 'property',
      urlPrefix: 'flats-for-sale-in',
      name: 'Flats for sale',
      purpose: 'sale',
      propertyKind: 'flat',
    },
    {
      kind: 'property',
      urlPrefix: 'flats-for-rent-in',
      name: 'Flats for rent',
      purpose: 'rent',
      propertyKind: 'flat',
    },
    {
      kind: 'property',
      urlPrefix: 'houses-for-sale-in',
      name: 'Houses for sale',
      purpose: 'sale',
      propertyKind: 'house',
    },
    {
      kind: 'property',
      urlPrefix: 'houses-for-rent-in',
      name: 'Houses for rent',
      purpose: 'rent',
      propertyKind: 'house',
    },
    {
      kind: 'property',
      urlPrefix: 'plots-for-sale-in',
      name: 'Plots for sale',
      purpose: 'sale',
      propertyKind: 'plot',
    },
    {
      kind: 'property',
      urlPrefix: 'plots-for-rent-in',
      name: 'Plots for rent',
      purpose: 'rent',
      propertyKind: 'plot',
    },
    {
      kind: 'property',
      urlPrefix: 'commercial-property-for-sale-in',
      name: 'Commercial property for sale',
      purpose: 'sale',
      propertyKind: 'commercial',
    },
    {
      kind: 'property',
      urlPrefix: 'commercial-property-for-rent-in',
      name: 'Commercial property for rent',
      purpose: 'rent',
      propertyKind: 'commercial',
    },
    {
      kind: 'directory',
      urlPrefix: 'property-agents-in',
      name: 'Property agents',
      accountType: 'agent',
    },
    {
      kind: 'directory',
      urlPrefix: 'property-consultants-in',
      name: 'Property consultants',
      accountType: 'consultant',
    },
    {
      kind: 'directory',
      urlPrefix: 'real-estate-agencies-in',
      name: 'Real estate agencies',
      accountType: 'agency',
    },
  ] satisfies SeedCategory[],
  /** Placeholder until the owner writes the real text (Admin → Content). */
  dataNotice: {
    body: 'We use your name and phone number to create your account, verify you and show your details to the people you choose to deal with on Hanu.property. Read how we handle your data before you continue.',
    links: [
      { label: 'Privacy Policy', url: '/privacy' },
      { label: 'Terms', url: '/terms' },
    ],
  },
};
