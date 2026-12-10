import { api, PageHeader } from '@hanu/web-kit';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { useReference } from '../api';
import { listingPath } from '../paths';
import { ListingForm } from './ListingForm';
import {
  asListingBody,
  LISTINGS_KEY,
  listingUrl,
  useMyListing,
  type ListingBody,
  type MyListing,
} from './listings-api';

/** New listing (`/listings/new`) or edit (`/listings/:id/edit`). Photos and submit are on the detail page. */
export function ListingEditPage() {
  const { id } = useParams();
  const existing = useMyListing(id);
  const reference = useReference();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (body: ListingBody) =>
      id === undefined
        ? api<MyListing>('/listing/listings', { method: 'POST', body })
        : api<MyListing>(listingUrl(id), { method: 'PUT', body }),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: LISTINGS_KEY });
      await navigate(listingPath(saved.id));
    },
  });

  if ((id !== undefined && existing.isPending) || reference.isPending)
    return <Loader2 aria-label="Loading" className="size-5 animate-spin text-zinc-400" />;
  if (existing.isError)
    return <p className="text-sm text-red-600">This listing could not be loaded.</p>;
  const live = existing.data?.status === 'live' || existing.data?.status === 'expired';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={id === undefined ? 'List a property' : 'Edit your listing'} />
      <p className="max-w-2xl text-sm text-zinc-600">
        {live
          ? 'Saving sends the listing back to staff; it leaves public view until approved again.'
          : 'Save first, then add photos and send it for review.'}
      </p>
      <ListingForm
        {...(existing.data === undefined ? {} : { listing: asListingBody(existing.data) })}
        error={save.error}
        pending={save.isPending}
        onSave={save.mutate}
      />
    </div>
  );
}
