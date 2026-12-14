import { api, toast } from '@hanu/web-kit';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export interface DisputeRow {
  id: string;
  unlockId: string;
  requirementId: string;
  accountId: string;
  reasonCode: string;
  status: string;
  parentDisputeId: string | null;
  createdAt: string;
}

export interface DisputeCase extends DisputeRow {
  raisedByUserId: string | null;
  detail: string | null;
  outcomeCode: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  unlockStatus: string;
  unlockedAt: string;
  buyerFakeCount: number;
  entries: { actorUserId: string; actionCode: string; note: string | null; createdAt: string }[];
  stages: { stage: string; note: string | null; createdAt: string }[];
}

const BASE = '/lead/admin/disputes';
const KEY = ['lead', 'admin', 'disputes'];

/** Oldest first within a status, 50 at a time. An empty status lists every dispute. */
export function useDisputes(status: string) {
  return useInfiniteQuery({
    queryKey: [...KEY, status],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams();
      if (status !== '') query.set('status', status);
      if (pageParam !== null) query.set('cursor', pageParam);
      const qs = query.toString();
      return api<{ data: DisputeRow[]; nextCursor: string | null }>(
        `${BASE}${qs === '' ? '' : `?${qs}`}`,
      );
    },
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useDispute(id: string) {
  return useQuery({
    queryKey: [...KEY, id],
    queryFn: () => api<DisputeCase>(`${BASE}/${id}`),
  });
}

/** `take`, `entries` or `decide`; each answers the case as it now stands. */
export function useDisputeAction(id: string, action: 'take' | 'entries' | 'decide', done: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: object) =>
      api<DisputeCase>(`${BASE}/${id}/${action}`, { method: 'POST', body }),
    onSuccess: async (saved) => {
      toast.success(done);
      queryClient.setQueryData([...KEY, id], saved);
      await queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
}
