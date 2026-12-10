import { PrivatePhoto } from '@hanu/web-kit';
import { Loader2 } from 'lucide-react';
import { Link } from 'react-router';
import { PATHS } from '../paths';
import { BASE, useListing } from './listings-api';

export interface FlagSideProps {
  listingId: string | null;
}

/** One side of a pair: title, status and the first photo. */
export function FlagSide({ listingId }: FlagSideProps) {
  const listing = useListing(listingId);
  if (listingId === null) return <p className="text-sm text-zinc-500">—</p>;
  if (listing.isPending)
    return <Loader2 aria-label="Loading" className="size-4 animate-spin text-zinc-400" />;
  if (listing.isError) return <p className="text-sm text-red-600">Could not be loaded.</p>;
  const cover = listing.data.media.find((m) => m.kind === 'photo');
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {cover === undefined ? null : (
        <PrivatePhoto
          path={`${BASE}/${listingId}/media/${cover.id}`}
          alt={`${listing.data.title} cover`}
        />
      )}
      <Link
        to={PATHS.listing(listingId)}
        className="break-words text-sm font-medium hover:text-accent"
      >
        {listing.data.title}
      </Link>
      <p className="text-xs text-zinc-500">
        {listing.data.address ?? '—'} · {listing.data.status}
      </p>
    </div>
  );
}
