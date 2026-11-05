import { Button, DataList, EmptyState, FilterTabs, PageHeader, SearchInput } from '@hanu/web-kit';
import { Link, useSearchParams } from 'react-router';
import { formatDateTime } from '../access/access-api';
import { PATHS } from '../paths';
import { useReferenceNames } from '../requirements/useReferenceNames';
import { useListingCounts, useListings, type ListingCounts, type ListingRow } from './listings-api';
import { ListingStatusBadge } from './ListingStatusBadge';

const TABS: { value: keyof ListingCounts; label: string; empty: string }[] = [
  { value: 'pending_review', label: 'Pending', empty: 'Nothing waiting for review' },
  { value: 'live', label: 'Live', empty: 'No live listings' },
  { value: 'rejected', label: 'Rejected', empty: 'No rejected listings' },
  { value: 'paused', label: 'Paused', empty: 'None paused' },
  { value: 'hidden', label: 'Hidden', empty: 'No hidden listings' },
  { value: 'expired', label: 'Expired', empty: 'None expired' },
  { value: 'removed', label: 'Removed', empty: 'None removed' },
  { value: 'all', label: 'All', empty: 'No listings yet' },
];

/** The listing queue. Opens on Pending while anything waits for review, otherwise on Live. */
export function ListingsPage() {
  const [params] = useSearchParams();
  const narrow = new URLSearchParams();
  const q = params.get('q');
  if (q !== null && q !== '') narrow.set('q', q);
  const counts = useListingCounts(narrow);
  const opening =
    counts.data === undefined || counts.data.pending_review > 0 ? 'pending_review' : 'live';
  const chosen = params.get('status');
  const status = chosen ?? opening;
  const ready = chosen !== null || !counts.isPending;
  const filter = new URLSearchParams(narrow);
  if (status !== 'all') filter.set('status', status);
  const list = useListings(filter, ready);
  const names = useReferenceNames();
  const tab = TABS.find((t) => t.value === status);
  const rows = list.data?.pages.flatMap((p) => p.data);

  const title = (l: ListingRow) => (
    <Link to={PATHS.listing(l.id)} className="font-medium hover:text-accent">
      {l.title}
    </Link>
  );
  const seller = (l: ListingRow) => (l.sellerKind === 'owner' ? 'Owner' : 'Professional');
  const flags = (l: ListingRow) =>
    l.openFlags > 0 ? (
      <span className="text-xs font-medium text-red-600">Possible duplicate</span>
    ) : null;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Listings"
        actions={
          <Link to={PATHS.listingFlags} className="text-sm text-accent hover:underline">
            Duplicate flags
          </Link>
        }
      />
      <FilterTabs
        label="Status"
        param="status"
        defaultValue={opening}
        tabs={TABS.map((t) => ({
          value: t.value,
          label: t.label,
          ...(counts.data === undefined ? {} : { count: counts.data[t.value] }),
        }))}
      />
      <SearchInput label="Search by title" />
      <DataList
        caption="Listings"
        rows={rows}
        rowKey={(l) => l.id}
        loading={!ready || list.isPending}
        error={list.error}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState
            title={narrow.has('q') ? 'No matches' : (tab?.empty ?? 'No listings yet')}
            description={narrow.has('q') ? 'Try another search.' : 'Other tabs may have some.'}
          />
        }
        columns={[
          {
            header: 'Listing',
            cell: (l) => (
              <div className="flex flex-col">
                {title(l)}
                {flags(l)}
              </div>
            ),
          },
          {
            header: 'Where',
            cell: (l) => `${names.type(l.propertyTypeId)} · ${names.place(l.cityId)}`,
          },
          { header: 'Seller', cell: seller },
          { header: 'Status', cell: (l) => <ListingStatusBadge status={l.status} /> },
          {
            header: 'Submitted',
            cell: (l) => (
              <span className="text-zinc-500">{formatDateTime(l.submittedAt ?? l.createdAt)}</span>
            ),
          },
        ]}
        card={(l) => (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              {title(l)}
              <p className="text-xs text-zinc-500">{seller(l)}</p>
              {flags(l)}
            </div>
            <ListingStatusBadge status={l.status} />
          </div>
        )}
      />
      {list.hasNextPage ? (
        <Button
          variant="secondary"
          className="self-center"
          loading={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          Load more
        </Button>
      ) : null}
    </div>
  );
}
