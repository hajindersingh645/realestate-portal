import { Button, PageHeader } from '@hanu/web-kit';
import { formatDateTime } from '../access/access-api';
import { usePaged } from './billing-api';
import { money } from './money';

export function OrdersPage() {
  const orders = usePaged('orders');
  const rows = orders.data?.pages.flatMap((page) => page.data);

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageHeader title="Orders" />
      {orders.isError ? <p className="text-sm text-red-600">Orders could not be loaded.</p> : null}
      {rows?.length === 0 ? <p className="text-sm text-zinc-600">No orders yet.</p> : null}
      <ul aria-label="Orders" className="flex flex-col gap-2">
        {rows?.map((o) => (
          <li key={o.id} className="rounded-lg border border-zinc-200 p-3 text-sm">
            <p className="font-medium">
              {o.buyerName} · {o.item} · {money(o.total, o.currency)}
            </p>
            <p className="text-xs text-zinc-500">
              {o.status} · {formatDateTime(o.createdAt)} · {o.id}
            </p>
          </li>
        ))}
      </ul>
      {orders.hasNextPage ? (
        <Button
          variant="secondary"
          loading={orders.isFetchingNextPage}
          onClick={() => {
            void orders.fetchNextPage();
          }}
        >
          Load more
        </Button>
      ) : null}
    </div>
  );
}
