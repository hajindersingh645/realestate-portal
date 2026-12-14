import { api, Button, FormDialog, TextField, textOf } from '@hanu/web-kit';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { BILLING_KEY, useBillingChange } from './billing-api';

interface AccountBillingProps {
  accountId: string;
}

interface Wallet {
  balance: number;
  subscription: { planName: string; periodEnd: string; leadUnlocksLeft: number } | null;
}

/** A professional account's plan and points, with a grant for goodwill or corrections. */
export function AccountBilling({ accountId }: AccountBillingProps) {
  const wallet = useQuery({
    queryKey: [...BILLING_KEY, 'wallet', accountId],
    queryFn: () => api<Wallet>(`/billing/admin/accounts/${accountId}/wallet`),
  });
  // The grant's own id: a double click or a retry gives the points once.
  const [grantId, setGrantId] = useState<string | null>(null);
  const grant = useBillingChange('Points granted', (body: object) =>
    api(`/billing/admin/accounts/${accountId}/points`, { method: 'POST', body }),
  );
  const close = () => {
    setGrantId(null);
    grant.reset();
  };
  const plan = wallet.data?.subscription;

  return (
    <section className="flex flex-col items-start gap-2 text-sm">
      <h2 className="font-semibold">Billing</h2>
      {wallet.isError ? <p className="text-red-600">Billing could not be loaded.</p> : null}
      {wallet.data === undefined ? null : (
        <>
          <p>
            {plan === null || plan === undefined
              ? 'No active plan'
              : `${plan.planName} until ${new Date(plan.periodEnd).toLocaleDateString()}, ${String(plan.leadUnlocksLeft)} unlocks left`}
          </p>
          <p>{wallet.data.balance} points</p>
        </>
      )}
      <Button
        variant="secondary"
        onClick={() => {
          setGrantId(crypto.randomUUID());
        }}
      >
        Grant points
      </Button>
      <FormDialog
        open={grantId !== null}
        title="Grant points"
        onClose={close}
        onSubmit={(form) => {
          grant.mutate(
            {
              id: grantId,
              points: Number(textOf(form, 'points')),
              reason: textOf(form, 'reason').trim(),
            },
            { onSuccess: close },
          );
        }}
        pending={grant.isPending}
        error={grant.error}
        submitLabel="Grant"
      >
        <TextField label="Points" name="points" type="number" />
        <TextField label="Reason" name="reason" />
      </FormDialog>
    </section>
  );
}
