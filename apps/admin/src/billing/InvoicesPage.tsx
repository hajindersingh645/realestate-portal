import { Button, PageHeader } from '@hanu/web-kit';
import { formatDateTime } from '../access/access-api';
import { downloadInvoice, usePaged } from './billing-api';
import { money } from './money';

export function InvoicesPage() {
  const invoices = usePaged('invoices');
  const rows = invoices.data?.pages.flatMap((page) => page.data);

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageHeader title="Invoices" />
      {invoices.isError ? (
        <p className="text-sm text-red-600">Invoices could not be loaded.</p>
      ) : null}
      {rows?.length === 0 ? <p className="text-sm text-zinc-600">No invoices yet.</p> : null}
      <ul aria-label="Invoices" className="flex flex-col gap-2">
        {rows?.map((i) => (
          <li
            key={i.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 p-3 text-sm"
          >
            <span>
              {i.kind === 'credit_note' ? 'Credit note ' : ''}
              {i.number} · {formatDateTime(i.issuedAt)} · {money(i.total, i.currency)}
            </span>
            {i.ready ? (
              <Button
                variant="secondary"
                onClick={() => {
                  void downloadInvoice(i);
                }}
              >
                Download
              </Button>
            ) : (
              <span className="text-zinc-500">Preparing</span>
            )}
          </li>
        ))}
      </ul>
      {invoices.hasNextPage ? (
        <Button
          variant="secondary"
          loading={invoices.isFetchingNextPage}
          onClick={() => {
            void invoices.fetchNextPage();
          }}
        >
          Load more
        </Button>
      ) : null}
    </div>
  );
}
