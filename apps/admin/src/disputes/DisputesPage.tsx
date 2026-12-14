import { Button, PageHeader, Select } from '@hanu/web-kit';
import { Link, useSearchParams } from 'react-router';
import { formatDateTime } from '../access/access-api';
import { PATHS } from '../paths';
import { useDisputes } from './disputes-api';
import { useLookupLabels } from './useLookupLabels';

const STATUSES = [
  { value: 'open', label: 'Open' },
  { value: 'investigating', label: 'Investigating' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
];

/** Disputes raised by professionals on leads they unlocked, oldest first. */
export function DisputesPage() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'open';
  const disputes = useDisputes(status);
  const reasons = useLookupLabels('dispute_reason');
  const rows = disputes.data?.pages.flatMap((page) => page.data);

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageHeader title="Disputes" />
      <Select
        label="Status"
        name="status"
        value={status}
        onChange={(e) => {
          setParams({ status: e.target.value });
        }}
        options={STATUSES}
      />
      {disputes.isError ? (
        <p className="text-sm text-red-600">Disputes could not be loaded.</p>
      ) : null}
      {rows?.length === 0 ? <p className="text-sm text-zinc-600">No disputes here.</p> : null}
      <ul aria-label="Disputes" className="flex flex-col gap-2">
        {rows?.map((d) => (
          <li key={d.id} className="rounded-lg border border-zinc-200 p-3 text-sm">
            <Link to={PATHS.dispute(d.id)} className="font-medium hover:underline">
              {d.parentDisputeId === null
                ? reasons.label(d.reasonCode)
                : 'Linked: buyer marked fake'}
            </Link>
            <p className="text-xs text-zinc-500">
              {d.status} · {formatDateTime(d.createdAt)}
            </p>
          </li>
        ))}
      </ul>
      {disputes.hasNextPage ? (
        <Button
          variant="secondary"
          loading={disputes.isFetchingNextPage}
          onClick={() => {
            void disputes.fetchNextPage();
          }}
        >
          Load more
        </Button>
      ) : null}
    </div>
  );
}
