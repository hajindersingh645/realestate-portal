import { api, ApiError, Button, ConfirmDialog, FormError, PageHeader } from '@hanu/web-kit';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useReference } from '../api';
import { listingPath, PATHS } from '../paths';
import { formatMoney } from '../requirements/requirements-api';
import { LISTINGS_KEY, listingUrl, useMyListing, type MyListing } from './listings-api';
import { ListingStatusBadge } from './ListingStatusBadge';
import { MediaManager } from './MediaManager';

const LINK =
  'inline-flex items-center rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-white hover:bg-accent-hover';
const EDITABLE = new Set(['draft', 'rejected', 'pending_review', 'live', 'expired']);
const SUBMITTABLE = new Set(['draft', 'rejected']);
const SLOT_ERRORS = {
  NO_SUBSCRIPTION: 'You need an active plan to list a property.',
  INSUFFICIENT_POINTS: 'Your plan’s listings are all in use and you do not have enough points.',
};

export function ListingDetailPage() {
  const { id = '' } = useParams();
  const listing = useMyListing(id);
  const reference = useReference();
  const [deleting, setDeleting] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: LISTINGS_KEY });
  };
  const action = useMutation({
    mutationFn: (path: 'submit' | 'refresh') =>
      api<MyListing>(`${listingUrl(id)}/${path}`, { method: 'POST' }),
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: () => api(listingUrl(id), { method: 'DELETE' }),
    onSuccess: async () => {
      await done();
      await navigate(PATHS.listings);
    },
  });

  if (listing.isPending)
    return <Loader2 aria-label="Loading" className="size-5 animate-spin text-zinc-400" />;
  if (listing.isError)
    return <p className="text-sm text-red-600">This listing could not be loaded.</p>;
  const l = listing.data;
  const currency = reference.data?.platform.currency ?? 'INR';
  const locale = reference.data?.platform.locale ?? 'en-IN';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={l.title}
        actions={
          <div className="flex flex-wrap gap-2">
            {EDITABLE.has(l.status) ? (
              <Link to={listingPath(l.id, true)} className={LINK}>
                Edit
              </Link>
            ) : null}
            {SUBMITTABLE.has(l.status) ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setDeleting(true);
                }}
              >
                Delete
              </Button>
            ) : null}
          </div>
        }
      />
      <div className="flex flex-wrap items-center gap-3 text-sm text-zinc-600">
        <ListingStatusBadge status={l.status} />
        <span>{formatMoney(l.price, currency, locale)}</span>
        {l.expiresAt === null || l.status !== 'live' ? null : (
          <span>Live until {new Date(l.expiresAt).toLocaleDateString(locale)}</span>
        )}
      </div>
      <FormError error={action.error} messages={SLOT_ERRORS} />
      {action.error instanceof ApiError && action.error.status === 402 ? (
        <Link to={PATHS.billing} className="text-sm font-medium text-accent hover:underline">
          Go to Billing
        </Link>
      ) : null}
      {l.status === 'rejected' ? (
        <p className="max-w-2xl rounded-lg border border-red-200 bg-red-50 p-4 text-sm">
          Not approved. Reason: <span className="font-medium">{l.rejectReason}</span>. Edit it, then
          send it again.
        </p>
      ) : null}
      {l.status === 'pending_review' ? (
        <p className="max-w-2xl text-sm text-zinc-600">Staff are checking your listing.</p>
      ) : null}
      {l.status === 'paused' ? (
        <p className="max-w-2xl text-sm text-zinc-600">
          Paused while your professional account is suspended.
        </p>
      ) : null}
      {SUBMITTABLE.has(l.status) ? (
        <div>
          <Button
            loading={action.isPending}
            onClick={() => {
              action.mutate('submit');
            }}
          >
            Send for review
          </Button>
        </div>
      ) : null}
      {l.status === 'expired' ? (
        <div className="flex max-w-2xl flex-col items-start gap-3 rounded-lg border border-zinc-200 p-4 text-sm">
          <p>This listing has expired and is no longer public.</p>
          <Button
            loading={action.isPending}
            onClick={() => {
              action.mutate('refresh');
            }}
          >
            Refresh listing
          </Button>
        </div>
      ) : null}
      <MediaManager
        listingId={l.id}
        editable={EDITABLE.has(l.status) && l.status !== 'pending_review'}
      />
      <ConfirmDialog
        open={deleting}
        title="Delete this listing?"
        message="It and its photos are deleted. This can't be undone."
        confirmLabel="Delete listing"
        danger
        pending={remove.isPending}
        error={remove.error}
        onConfirm={() => {
          remove.mutate();
        }}
        onClose={() => {
          setDeleting(false);
        }}
      />
    </div>
  );
}
