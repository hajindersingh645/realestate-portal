import type { ListingDecision, ListingStatus } from '@hanu/contracts';
import { api, toast } from '@hanu/web-kit';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export interface ListingRow {
  id: string;
  status: ListingStatus;
  title: string;
  purpose: string;
  propertyTypeId: string;
  cityId: string;
  sellerKind: 'account' | 'owner';
  accountId: string | null;
  createdBy: string;
  openFlags: number;
  submittedAt: string | null;
  createdAt: string;
}

export interface ListingDetail extends Omit<ListingRow, 'openFlags'> {
  description: string;
  price: string;
  priceNegotiable: boolean;
  localityId: string | null;
  projectName: string | null;
  address: string | null;
  bedrooms: number | null;
  areaValue: string;
  areaUnit: string;
  attributes: Record<string, unknown>;
  amenities: string[];
  projectLicenseNumber: string | null;
  publishedAt: string | null;
  expiresAt: string | null;
  media: { id: string; kind: string; contentType: string; sort: number }[];
  transitions: {
    fromStatus: string | null;
    toStatus: string;
    reason: string | null;
    actorUserId: string | null;
    createdAt: string;
  }[];
  flags: {
    id: string;
    kind: string;
    matchedListingId: string | null;
    status: string;
    createdAt: string;
  }[];
}

export interface ListingFlag {
  id: string;
  listingId: string;
  kind: string;
  matchedListingId: string | null;
  createdAt: string;
}

export type ListingCounts = Record<Exclude<ListingStatus, 'draft'> | 'all', number>;

export const BASE = '/listing/admin/listings';
const KEY = ['listing', 'admin'];
const qs = (params: URLSearchParams) => {
  const s = params.toString();
  return s === '' ? '' : `?${s}`;
};

export function useListings(filter: URLSearchParams, enabled: boolean) {
  return useInfiniteQuery({
    enabled,
    queryKey: [...KEY, 'list', filter.toString()],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams(filter);
      if (pageParam !== null) query.set('cursor', pageParam);
      return api<{ data: ListingRow[]; nextCursor: string | null }>(`${BASE}${qs(query)}`);
    },
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useListingCounts(filter: URLSearchParams) {
  return useQuery({
    queryKey: [...KEY, 'counts', filter.toString()],
    queryFn: () => api<ListingCounts>(`${BASE}/counts${qs(filter)}`),
  });
}

export function useListing(id: string | null) {
  return useQuery({
    queryKey: [...KEY, 'one', id],
    queryFn: () => api<ListingDetail>(`${BASE}/${id ?? ''}`),
    enabled: id !== null,
  });
}

export function useListingDecision(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { action: ListingDecision; reason?: string }) =>
      api<ListingDetail>(`${BASE}/${id}/decision`, { method: 'POST', body }),
    onSuccess: async (saved) => {
      toast.success(`Listing is now ${saved.status.replace('_', ' ')}`);
      await queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
}

export function useFlags() {
  return useQuery({
    queryKey: [...KEY, 'flags'],
    queryFn: () => api<ListingFlag[]>('/listing/admin/flags'),
  });
}

export function useResolveFlag() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/listing/admin/flags/${id}/resolve`, { method: 'POST' }),
    onSuccess: async () => {
      toast.success('Flag resolved');
      await queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
}

/** What staff may do from each status; the server refuses anything else with 409. */
export const LISTING_ACTIONS = new Map<ListingStatus, { action: ListingDecision; label: string }[]>(
  [
    [
      'pending_review',
      [
        { action: 'approve', label: 'Approve' },
        { action: 'reject', label: 'Reject' },
        { action: 'remove', label: 'Remove' },
      ],
    ],
    [
      'live',
      [
        { action: 'hide', label: 'Hide' },
        { action: 'remove', label: 'Remove' },
      ],
    ],
    ['paused', [{ action: 'remove', label: 'Remove' }]],
    ['hidden', [{ action: 'remove', label: 'Remove' }]],
    ['expired', [{ action: 'remove', label: 'Remove' }]],
  ],
);

export const DECISION_MESSAGES = new Map<ListingDecision, string>([
  ['approve', 'It goes live for 60 days with public photos, and the seller gets an SMS.'],
  ['reject', 'The seller sees your reason as written, can edit and resubmit.'],
  ['hide', 'It leaves the public site and its public photos are deleted.'],
  ['remove', 'It is removed for good. The seller cannot bring it back.'],
]);
