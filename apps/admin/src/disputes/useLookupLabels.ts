import { api } from '@hanu/web-kit';
import { useQuery } from '@tanstack/react-query';

export interface LookupOption {
  group: string;
  code: string;
  label: string;
}

/** Active lookups of one group from catalog's reference data, and a label for any code. */
export function useLookupLabels(group: string): {
  options: LookupOption[];
  label: (code: string) => string;
} {
  const reference = useQuery({
    queryKey: ['catalog', 'reference'],
    queryFn: () => api<{ lookups: LookupOption[] }>('/catalog/reference'),
    staleTime: 5 * 60_000,
  });
  const options = (reference.data?.lookups ?? []).filter((l) => l.group === group);
  const labels = new Map(options.map((o) => [o.code, o.label]));
  return { options, label: (code) => labels.get(code) ?? code.replaceAll('_', ' ') };
}
