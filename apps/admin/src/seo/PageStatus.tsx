import { useQuery } from '@tanstack/react-query';
import { api, ApiError, StatusBadge } from '@hanu/web-kit';
import type { SeoPage } from './types';

export interface PageStatusProps {
  path: string;
  override: SeoPage | undefined;
}

type Resolved = { type: 'page' } | { type: 'redirect'; to: string } | { type: 'missing' };

/** The page's address and what the public site answers for it right now. */
export function PageStatus({ path, override }: PageStatusProps) {
  const resolved = useQuery({
    queryKey: ['catalog', 'resolve', path],
    queryFn: async (): Promise<Resolved> => {
      try {
        return await api<Resolved>(`/catalog/pages/resolve?path=${encodeURIComponent(path)}`);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return { type: 'missing' };
        throw error;
      }
    },
  });

  let answer = 'Checking…';
  if (resolved.isError) answer = 'Could not check';
  else if (resolved.data?.type === 'page') answer = 'Live';
  else if (resolved.data?.type === 'redirect') answer = `Redirects to ${resolved.data.to}`;
  else if (resolved.data?.type === 'missing')
    answer = 'Not live: the page is switched off, or its category, city or locality is inactive';

  return (
    <dl className="grid gap-2 rounded-lg border border-zinc-200 p-4 text-sm sm:grid-cols-3">
      <div>
        <dt className="text-zinc-500">Address</dt>
        <dd className="font-medium break-all">{path}</dd>
      </div>
      <div>
        <dt className="text-zinc-500">Public site</dt>
        <dd className="font-medium">{answer}</dd>
      </div>
      <div>
        <dt className="text-zinc-500">Override</dt>
        <dd>
          {override === undefined ? (
            <span className="font-medium">None (template text)</span>
          ) : (
            <StatusBadge tone={override.enabled ? 'success' : 'neutral'}>
              {override.enabled ? 'On' : 'Off'}
            </StatusBadge>
          )}
        </dd>
      </div>
    </dl>
  );
}
