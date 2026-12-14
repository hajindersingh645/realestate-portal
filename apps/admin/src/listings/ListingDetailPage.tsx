import type { ListingDecision } from '@hanu/contracts';
import { Button, ConfirmDialog, PageHeader, PrivatePhoto } from '@hanu/web-kit';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatDateTime } from '../access/access-api';
import { PATHS } from '../paths';
import { useReferenceNames } from '../requirements/useReferenceNames';
import {
  BASE,
  DECISION_MESSAGES,
  LISTING_ACTIONS,
  useListing,
  useListingDecision,
} from './listings-api';
import { ListingStatusBadge } from './ListingStatusBadge';

const ERRORS = {
  CONFLICT: 'Someone already decided this listing. Reload to see it.',
  NO_SUBSCRIPTION: 'The seller has no active plan, so this listing cannot go live yet.',
  INSUFFICIENT_POINTS: 'The seller has no free plan slot and not enough points.',
  OWNER_LIMIT: 'This owner already has the number of live listings allowed.',
};

/** One listing with its private photos, for staff to check and decide. */
export function ListingDetailPage() {
  const id = useParams().id ?? '';
  const listing = useListing(id);
  const decision = useListingDecision(id);
  const names = useReferenceNames();
  const [choice, setChoice] = useState<{ action: ListingDecision; label: string } | null>(null);

  if (listing.isPending)
    return <Loader2 aria-label="Loading" className="size-5 animate-spin text-zinc-400" />;
  if (listing.isError)
    return <p className="text-sm text-red-600">This listing could not be loaded.</p>;
  const l = listing.data;
  const actions = LISTING_ACTIONS.get(l.status) ?? [];
  const details: [string, string][] = [
    [
      'Seller',
      l.sellerKind === 'owner'
        ? `Owner (user ${l.createdBy})`
        : `Professional account ${l.accountId ?? ''}`,
    ],
    ['For', `${l.purpose === 'sale' ? 'Sale' : 'Rent'} · ${names.type(l.propertyTypeId)}`],
    [
      'Where',
      [l.localityId, l.cityId]
        .filter((x) => x !== null)
        .map(names.place)
        .join(', '),
    ],
    ['Address', [l.projectName, l.address].filter((x) => x !== null).join(', ') || '—'],
    ['Price', `${names.money(l.price)}${l.priceNegotiable ? ' (negotiable)' : ''}`],
    ['Size', `${l.areaValue} ${l.areaUnit}`],
    ['Bedrooms', l.bedrooms === null ? '—' : String(l.bedrooms)],
    [
      'Details',
      Object.entries(l.attributes)
        .map(([k, v]) => `${k}: ${String(v)}`)
        .join(' · ') || '—',
    ],
    ['Amenities', l.amenities.join(', ') || '—'],
    ['RERA', l.projectLicenseNumber ?? '—'],
    ['Live until', l.expiresAt === null ? '—' : formatDateTime(l.expiresAt)],
  ];
  const openFlags = l.flags.filter((f) => f.status === 'open');

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Link to={PATHS.listings} className="text-sm text-zinc-500 hover:text-zinc-800">
        ← Listings
      </Link>
      <PageHeader
        title={l.title}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ListingStatusBadge status={l.status} />
            {actions.map((x) => (
              <Button
                key={x.action}
                variant={x.action === 'approve' ? 'primary' : 'secondary'}
                onClick={() => {
                  decision.reset();
                  setChoice(x);
                }}
              >
                {x.label}
              </Button>
            ))}
          </div>
        }
      />
      {openFlags.length > 0 ? (
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm">
          Possible duplicate of{' '}
          {openFlags.map((f) =>
            f.matchedListingId === null ? null : (
              <Link
                key={f.id}
                to={PATHS.listing(f.matchedListingId)}
                className="font-medium underline"
              >
                another listing
              </Link>
            ),
          )}
          . See{' '}
          <Link to={PATHS.listingFlags} className="underline">
            Duplicate flags
          </Link>
          .
        </p>
      ) : null}
      <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
        {details.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-zinc-500">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">Description</h2>
        <p className="whitespace-pre-line text-sm text-zinc-700">{l.description}</p>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">Photos and floor plans</h2>
        {l.media.length === 0 ? <p className="text-sm text-zinc-500">None.</p> : null}
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {l.media.map((m, i) => (
            <li key={m.id}>
              <PrivatePhoto
                path={`${BASE}/${l.id}/media/${m.id}`}
                alt={`${m.kind === 'photo' ? 'Photo' : 'Floor plan'} ${String(i + 1)}`}
              />
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">History</h2>
        <ol aria-label="History" className="flex flex-col gap-2">
          {l.transitions.map((t) => (
            <li
              key={`${t.createdAt}-${t.toStatus}`}
              className="rounded-lg border border-zinc-200 p-3 text-sm"
            >
              <p className="font-medium">
                {t.fromStatus === null ? 'Created' : `${t.fromStatus} → ${t.toStatus}`}
              </p>
              <p className="text-xs text-zinc-500">{formatDateTime(t.createdAt)}</p>
              {t.reason === null ? null : <p className="mt-1 whitespace-pre-line">{t.reason}</p>}
            </li>
          ))}
        </ol>
      </section>
      {choice === null ? null : (
        <ConfirmDialog
          open
          title={`${choice.label} this listing?`}
          message={DECISION_MESSAGES.get(choice.action) ?? ''}
          confirmLabel={choice.label}
          danger={choice.action !== 'approve'}
          reasonRequired={choice.action !== 'approve'}
          pending={decision.isPending}
          error={decision.error}
          errorMessages={ERRORS}
          onClose={() => {
            setChoice(null);
          }}
          onConfirm={(reason) => {
            decision.mutate(
              choice.action === 'approve'
                ? { action: 'approve' }
                : { action: choice.action, reason },
              {
                onSuccess: () => {
                  setChoice(null);
                },
              },
            );
          }}
        />
      )}
    </div>
  );
}
