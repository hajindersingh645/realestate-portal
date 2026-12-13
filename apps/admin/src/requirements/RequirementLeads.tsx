import { formatDateTime } from '../access/access-api';
import { useRequirementLeads } from './requirements-api';

interface RequirementLeadsProps {
  requirementId: string;
}

/** `site_visit` → `Site visit`. */
function words(code: string): string {
  const text = code.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** For staff: each account that unlocked this buyer and the stages it recorded. */
export function RequirementLeads({ requirementId }: RequirementLeadsProps) {
  const leads = useRequirementLeads(requirementId, true);

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold">Leads</h2>
      {leads.isError ? (
        <p className="text-sm text-red-600">The leads could not be loaded.</p>
      ) : null}
      <ul aria-label="Leads" className="flex flex-col gap-2">
        {leads.data?.data.map((lead) => (
          <li key={lead.unlockId} className="rounded-lg border border-zinc-200 p-3 text-sm">
            <p className="font-medium">{lead.accountName ?? 'Unknown account'}</p>
            <p className="text-xs text-zinc-500">
              {words(lead.stage)} · unlocked {formatDateTime(lead.unlockedAt)}
            </p>
            {lead.events.map((e) => (
              <p key={e.stage} className="mt-1">
                {[
                  words(e.stage),
                  e.lostReasonCode?.replaceAll('_', ' '),
                  e.note,
                  formatDateTime(e.createdAt),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
