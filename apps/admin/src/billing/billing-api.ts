import { api, apiBlob, toast } from '@hanu/web-kit';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type UseInfiniteQueryResult,
  type UseMutationResult,
} from '@tanstack/react-query';

const BASE = '/billing/admin';
export const BILLING_KEY = ['billing'];

export interface Plan {
  id: string;
  code: string;
  name: string;
  version: number;
  isCurrent: boolean;
  isActive: boolean;
  limits: { leadUnlocks: number; activeListings: number };
  prices: { id: string; interval: string; amount: string }[];
}
export interface Pack {
  id: string;
  points: number;
  price: string;
  isActive: boolean;
}
export interface Order {
  id: string;
  createdAt: string;
  status: string;
  item: string;
  buyerName: string;
  total: string;
  currency: string;
}
export interface Invoice {
  id: string;
  number: string;
  kind: string;
  issuedAt: string;
  total: string;
  currency: string;
  ready: boolean;
}

export const usePlans = () =>
  useQuery({
    queryKey: [...BILLING_KEY, 'plans'],
    queryFn: () => api<{ data: Plan[] }>(`${BASE}/plans`),
  });
export const usePacks = () =>
  useQuery({
    queryKey: [...BILLING_KEY, 'packs'],
    queryFn: () => api<{ data: Pack[] }>(`${BASE}/point-packs`),
  });
export const useSettings = () =>
  useQuery({
    queryKey: [...BILLING_KEY, 'settings'],
    queryFn: () => api<{ data: { key: string; value: unknown }[] }>(`${BASE}/settings`),
  });

interface Paged {
  orders: Order;
  invoices: Invoice;
}

/** A list too long for one screen, 50 at a time. */
export function usePaged<K extends keyof Paged>(
  path: K,
): UseInfiniteQueryResult<InfiniteData<{ data: Paged[K][]; nextCursor: string | null }>> {
  return useInfiniteQuery({
    queryKey: [...BILLING_KEY, path],
    queryFn: ({ pageParam }) =>
      api<{ data: Paged[K][]; nextCursor: string | null }>(
        `${BASE}/${path}${pageParam === '' ? '' : `?cursor=${encodeURIComponent(pageParam)}`}`,
      ),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** Any staff change to billing: send, say it worked, reload what is on screen. */
export function useBillingChange<T>(
  done: string,
  send: (input: T) => Promise<unknown>,
): UseMutationResult<unknown, Error, T> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: async () => {
      toast.success(done);
      await queryClient.invalidateQueries({ queryKey: BILLING_KEY });
    },
  });
}

export async function downloadInvoice(invoice: Invoice): Promise<void> {
  try {
    const url = URL.createObjectURL(await apiBlob(`${BASE}/invoices/${invoice.id}/pdf`));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${invoice.number.replaceAll('/', '-')}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  } catch {
    toast.error('The invoice could not be downloaded');
  }
}
