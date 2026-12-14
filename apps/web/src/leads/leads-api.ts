import { api } from '@hanu/web-kit';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MyRequirement } from '../requirements/requirements-api';

export type MyLead = Pick<
  MyRequirement,
  | 'id'
  | 'purpose'
  | 'propertyTypeId'
  | 'areas'
  | 'budgetMin'
  | 'budgetMax'
  | 'bedrooms'
  | 'areaMin'
  | 'areaMax'
  | 'areaUnit'
  | 'possession'
  | 'timeline'
  | 'loanNeeded'
  | 'notes'
> & { unlockId: string; unlockedAt: string; buyer: { name: string; phone: string } };

export function useMyLeads() {
  return useQuery({
    queryKey: ['leads', 'mine'],
    queryFn: () => api<{ data: MyLead[] }>('/lead/my-leads'),
  });
}

export interface LeadTimeline {
  unlockId: string;
  stage: string;
  events: {
    stage: string;
    lostReasonCode: string | null;
    note: string | null;
    createdAt: string;
  }[];
  notes: { id: string; body: string; createdAt: string }[];
  /** The latest dispute on this lead, if one was raised. */
  dispute: {
    status: string;
    reasonCode: string;
    detail: string | null;
    decisionNote: string | null;
    createdAt: string;
  } | null;
}

const timelineKey = (unlockId: string) => ['leads', unlockId];

export function useLead(unlockId: string) {
  return useQuery({
    queryKey: timelineKey(unlockId),
    queryFn: () => api<LeadTimeline>(`/lead/my-leads/${unlockId}`),
  });
}

/** `stage` moves the lead on, `notes` adds a private note, `dispute` reports a bad lead. All answer the new timeline. */
export function useLeadChange(unlockId: string, kind: 'stage' | 'notes' | 'dispute') {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: object) =>
      api<LeadTimeline>(`/lead/my-leads/${unlockId}/${kind}`, { method: 'POST', body }),
    onSuccess: (saved) => {
      queryClient.setQueryData(timelineKey(unlockId), saved);
    },
  });
}
