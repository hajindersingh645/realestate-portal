import { api, FormDialog, TextField, textOf } from '@hanu/web-kit';
import { useQuery } from '@tanstack/react-query';
import { formatDateTime } from '../access/access-api';
import { BILLING_KEY, useBillingChange, type Order } from './billing-api';
import { money, toMinor } from './money';

interface OrderRefundsProps {
  order: Order;
  onClose: () => void;
}

interface Refund {
  id: string;
  amount: string;
  reason: string;
  status: string;
  createdAt: string;
}

/** Money given back on one order so far, and a form to give back more. */
export function OrderRefunds({ order, onClose }: OrderRefundsProps) {
  const path = `/billing/admin/orders/${order.id}/refunds`;
  const refunds = useQuery({
    queryKey: [...BILLING_KEY, 'refunds', order.id],
    queryFn: () => api<{ data: Refund[] }>(path),
  });
  const refund = useBillingChange('Refund sent', (body: object) =>
    api(path, { method: 'POST', body }),
  );

  return (
    <FormDialog
      open
      title={`Refund · ${order.buyerName} · ${money(order.total, order.currency)}`}
      onClose={onClose}
      onSubmit={(form) => {
        refund.mutate(
          { amount: toMinor(textOf(form, 'amount')) ?? '', reason: textOf(form, 'reason').trim() },
          { onSuccess: onClose },
        );
      }}
      pending={refund.isPending}
      error={refund.error}
    >
      <ul aria-label="Refunds" className="flex flex-col gap-1 text-sm">
        {refunds.data?.data.map((r) => (
          <li key={r.id}>
            {money(r.amount, order.currency)} · {r.status} · {formatDateTime(r.createdAt)} ·{' '}
            {r.reason}
          </li>
        ))}
      </ul>
      <TextField
        label="Amount to refund (₹, GST included)"
        name="amount"
        inputMode="decimal"
        required
      />
      <TextField label="Reason" name="reason" required minLength={3} maxLength={300} />
    </FormDialog>
  );
}
