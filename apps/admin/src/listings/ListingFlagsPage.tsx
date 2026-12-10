import { Button, EmptyState, PageHeader } from '@hanu/web-kit';
import { Loader2 } from 'lucide-react';
import { Link } from 'react-router';
import { PATHS } from '../paths';
import { FlagSide } from './FlagSide';
import { useFlags, useResolveFlag, type ListingFlag } from './listings-api';

/** Open duplicate flags: the new listing beside the live one it matched. Not blocked, only shown. */
export function ListingFlagsPage() {
  const flags = useFlags();
  const resolve = useResolveFlag();

  return (
    <div className="flex flex-col gap-5">
      <Link to={PATHS.listings} className="text-sm text-zinc-500 hover:text-zinc-800">
        ← Listings
      </Link>
      <PageHeader title="Duplicate flags" />
      {flags.isPending ? (
        <Loader2 aria-label="Loading" className="size-5 animate-spin text-zinc-400" />
      ) : null}
      {flags.isError ? <p className="text-sm text-red-600">Flags could not be loaded.</p> : null}
      {flags.data?.length === 0 ? (
        <EmptyState title="No open flags" description="Possible duplicates show here." />
      ) : null}
      <ul className="flex flex-col gap-4">
        {(flags.data ?? []).map((f: ListingFlag) => (
          <li key={f.id} className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FlagSide listingId={f.listingId} />
              <FlagSide listingId={f.matchedListingId} />
            </div>
            <div>
              <Button
                variant="secondary"
                loading={resolve.isPending && resolve.variables === f.id}
                onClick={() => {
                  resolve.mutate(f.id);
                }}
              >
                Resolve
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
