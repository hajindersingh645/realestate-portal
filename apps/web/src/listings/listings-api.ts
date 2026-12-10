import type { ListingMediaKind, ListingPurpose, ListingStatus } from '@hanu/contracts';
import { api } from '@hanu/web-kit';
import { useQuery } from '@tanstack/react-query';

/** What the seller writes; `PUT` sends it again in full. Money in minor units, as a string. */
export interface ListingBody {
  purpose: ListingPurpose;
  propertyTypeId: string;
  title: string;
  description: string;
  price: string;
  priceNegotiable?: boolean;
  cityId: string;
  localityId?: string;
  projectName?: string;
  address?: string;
  bedrooms?: number;
  areaValue: string;
  areaUnit: string;
  attributes?: Record<string, number | boolean | string>;
  amenities?: string[];
  projectLicenseNumber?: string;
}

export interface MyListing {
  id: string;
  status: ListingStatus;
  purpose: ListingPurpose;
  propertyTypeId: string;
  title: string;
  slug: string;
  description: string;
  price: string;
  priceNegotiable: boolean;
  cityId: string;
  localityId: string | null;
  projectName: string | null;
  address: string | null;
  bedrooms: number | null;
  areaValue: string;
  areaUnit: string;
  attributes: Record<string, number | boolean | string>;
  amenities: string[];
  projectLicenseNumber: string | null;
  publishedAt: string | null;
  expiresAt: string | null;
  rejectReason: string | null;
  createdAt: string;
}

export interface ListingMedia {
  id: string;
  kind: ListingMediaKind;
  contentType: string;
  sort: number;
}

export const LISTINGS_KEY = ['listings', 'mine'];
export const listingUrl = (id: string) => `/listing/listings/mine/${id}`;

export function useMyListings() {
  return useQuery({
    queryKey: LISTINGS_KEY,
    queryFn: () => api<{ data: MyListing[] }>('/listing/listings/mine'),
  });
}

export function useMyListing(id: string | undefined) {
  return useQuery({
    queryKey: [...LISTINGS_KEY, id],
    queryFn: () => api<MyListing>(listingUrl(id ?? '')),
    enabled: id !== undefined,
  });
}

export function useListingMedia(id: string) {
  return useQuery({
    queryKey: [...LISTINGS_KEY, id, 'media'],
    queryFn: () => api<ListingMedia[]>(`${listingUrl(id)}/media`),
  });
}

/** The editable fields of a saved listing, as the form sends them. */
export function asListingBody(l: MyListing): ListingBody {
  return {
    purpose: l.purpose,
    propertyTypeId: l.propertyTypeId,
    title: l.title,
    description: l.description,
    price: l.price,
    priceNegotiable: l.priceNegotiable,
    cityId: l.cityId,
    areaValue: l.areaValue,
    areaUnit: l.areaUnit,
    attributes: l.attributes,
    amenities: l.amenities,
    ...(l.localityId === null ? {} : { localityId: l.localityId }),
    ...(l.projectName === null ? {} : { projectName: l.projectName }),
    ...(l.address === null ? {} : { address: l.address }),
    ...(l.bedrooms === null ? {} : { bedrooms: l.bedrooms }),
    ...(l.projectLicenseNumber === null ? {} : { projectLicenseNumber: l.projectLicenseNumber }),
  };
}
