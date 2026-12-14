import { api, toast } from '@hanu/web-kit';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export interface Plan {
  id: string;
  name: string;
  limits: { leadUnlocks: number; activeListings: number };
  prices: { id: string; interval: string; amount: string }[];
}
export interface Pack {
  id: string;
  points: number;
  price: string;
}
export interface Wallet {
  balance: number;
  subscription: {
    planName: string;
    periodEnd: string;
    leadUnlocks: number;
    leadUnlocksLeft: number;
    activeListings: number;
  } | null;
}
export interface Invoice {
  id: string;
  number: string;
  kind: string;
  issuedAt: string;
  currency: string;
  total: string;
  ready: boolean;
}
export interface Mandate {
  available: boolean;
  active: boolean;
  method: string | null;
}

export const BILLING_KEY = ['billing'];

export const usePlans = () =>
  useQuery({
    queryKey: [...BILLING_KEY, 'plans'],
    queryFn: () => api<{ data: Plan[] }>('/billing/plans'),
  });
export const usePacks = () =>
  useQuery({
    queryKey: [...BILLING_KEY, 'packs'],
    queryFn: () => api<{ data: Pack[] }>('/billing/point-packs'),
  });
export const useWallet = (enabled: boolean) =>
  useQuery({
    queryKey: [...BILLING_KEY, 'wallet'],
    queryFn: () => api<Wallet>('/billing/wallet'),
    enabled,
  });
export const useInvoices = () =>
  useQuery({
    queryKey: [...BILLING_KEY, 'invoices'],
    queryFn: () => api<{ data: Invoice[] }>('/billing/invoices'),
  });
export const useMandate = (enabled: boolean) =>
  useQuery({
    queryKey: [...BILLING_KEY, 'mandate'],
    queryFn: () => api<Mandate>('/billing/mandate'),
    enabled,
  });

export function useCancelMandate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<Mandate>('/billing/mandate', { method: 'DELETE' }),
    onSuccess: async () => {
      toast.success('Automatic renewal is off');
      await queryClient.invalidateQueries({ queryKey: BILLING_KEY });
    },
  });
}
