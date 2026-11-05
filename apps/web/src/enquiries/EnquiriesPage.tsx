import { api, DataList, EmptyState, PageHeader } from '@hanu/web-kit';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useReference } from '../api';
import { listingPath } from '../paths';

interface Enquiry {
  id: string;
  listingId: string;
  listingTitle: string;
  message: string;
  buyerName: string | null;
  buyerPhone: string | null;
  createdAt: string;
}

/** Messages buyers sent on the seller's listings, newest first. */
export function EnquiriesPage() {
  const list = useQuery({
    queryKey: ['enquiries', 'mine'],
    queryFn: () =>
      api<{ data: Enquiry[]; contactsUnavailable: boolean }>('/listing/enquiries/mine'),
  });
  const locale = useReference().data?.platform.locale ?? 'en-IN';
  const buyer = (e: Enquiry) =>
    e.buyerName === null ? (
      '—'
    ) : (
      <span className="flex flex-col">
        <span className="font-medium text-zinc-900">{e.buyerName}</span>
        {e.buyerPhone === null ? null : (
          <a href={`tel:${e.buyerPhone}`} className="text-accent hover:underline">
            {e.buyerPhone}
          </a>
        )}
      </span>
    );
  const listing = (e: Enquiry) => (
    <Link to={listingPath(e.listingId)} className="hover:underline">
      {e.listingTitle}
    </Link>
  );
  const when = (e: Enquiry) => new Date(e.createdAt).toLocaleDateString(locale);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Enquiries" />
      {list.data?.contactsUnavailable === true ? (
        <p className="max-w-2xl rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">
          Buyer names and numbers could not be loaded just now. Try again in a minute.
        </p>
      ) : null}
      <DataList
        caption="Enquiries"
        rows={list.data?.data}
        rowKey={(e) => e.id}
        loading={list.isPending}
        error={list.error}
        onRetry={() => {
          void list.refetch();
        }}
        empty={
          <EmptyState
            title="No enquiries yet"
            description="Buyers' messages on your live listings show here."
          />
        }
        columns={[
          { header: 'Buyer', cell: buyer },
          { header: 'Listing', cell: listing },
          { header: 'Message', cell: (e) => e.message },
          { header: 'Date', cell: when },
        ]}
        card={(e) => (
          <div className="flex flex-col gap-1.5 text-sm">
            {buyer(e)}
            {listing(e)}
            <p className="text-zinc-700">{e.message}</p>
            <span className="text-zinc-500">{when(e)}</span>
          </div>
        )}
      />
    </div>
  );
}
