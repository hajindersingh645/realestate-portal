import { DataList, EmptyState, PageHeader } from '@hanu/web-kit';
import { Link } from 'react-router';
import { useReference } from '../api';
import { listingPath, PATHS } from '../paths';
import { formatMoney } from '../requirements/requirements-api';
import { useMyListings, type MyListing } from './listings-api';
import { ListingStatusBadge } from './ListingStatusBadge';

const NEW_LINK =
  'inline-flex items-center rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-white hover:bg-accent-hover';

export function MyListingsPage() {
  const list = useMyListings();
  const reference = useReference();
  const currency = reference.data?.platform.currency ?? 'INR';
  const locale = reference.data?.platform.locale ?? 'en-IN';
  const price = (l: MyListing) => formatMoney(l.price, currency, locale);
  const open = (l: MyListing) => (
    <Link to={listingPath(l.id)} className="font-medium text-zinc-900 hover:underline">
      {l.title}
    </Link>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="My listings"
        actions={
          <Link to={PATHS.newListing} className={NEW_LINK}>
            List a property
          </Link>
        }
      />
      <DataList
        caption="My listings"
        rows={list.data?.data}
        rowKey={(l) => l.id}
        loading={list.isPending}
        error={list.error}
        onRetry={() => {
          void list.refetch();
        }}
        empty={
          <EmptyState
            title="No listings yet"
            description="List a property; staff check it before buyers see it."
          />
        }
        columns={[
          { header: 'Listing', cell: open },
          { header: 'Price', cell: price },
          { header: 'For', cell: (l) => (l.purpose === 'sale' ? 'Sale' : 'Rent') },
          { header: 'Status', cell: (l) => <ListingStatusBadge status={l.status} /> },
        ]}
        card={(l) => (
          <div className="flex flex-col gap-1.5">
            {open(l)}
            <span className="text-sm text-zinc-600">{price(l)}</span>
            <ListingStatusBadge status={l.status} />
          </div>
        )}
      />
    </div>
  );
}
