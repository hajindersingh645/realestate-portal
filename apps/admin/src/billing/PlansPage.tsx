import { ACCOUNT_TYPES } from '@hanu/contracts';
import { api, Button, FormDialog, PageHeader, TextField, textOf } from '@hanu/web-kit';
import { useState } from 'react';
import { useBillingChange, usePacks, usePlans, type Plan } from './billing-api';
import { money, toMinor } from './money';

const CARD = 'flex flex-col items-start gap-2 rounded-lg border border-zinc-200 p-4 text-sm';

/** What is on sale. Nothing is edited: a change is a new plan version, price or pack. */
export function PlansPage() {
  const plans = usePlans();
  const packs = usePacks();
  const [adding, setAdding] = useState<'plan' | 'pack' | null>(null);
  const [pricing, setPricing] = useState<Plan | null>(null);
  const addPlan = useBillingChange('Plan saved', (body: object) =>
    api('/billing/admin/plans', { method: 'POST', body }),
  );
  const addPrice = useBillingChange('Price saved', (input: { id: string; amount: string }) =>
    api(`/billing/admin/plans/${input.id}/prices`, {
      method: 'POST',
      body: { interval: 'monthly', amount: input.amount },
    }),
  );
  const toggle = useBillingChange('Plan updated', (plan: Plan) =>
    api(`/billing/admin/plans/${plan.id}`, { method: 'PATCH', body: { isActive: !plan.isActive } }),
  );
  const addPack = useBillingChange('Pack added', (body: object) =>
    api('/billing/admin/point-packs', { method: 'POST', body }),
  );
  const retire = useBillingChange('Pack retired', (id: string) =>
    api(`/billing/admin/point-packs/${id}/retire`, { method: 'POST' }),
  );
  const close = () => {
    setAdding(null);
    setPricing(null);
    addPlan.reset();
    addPrice.reset();
    addPack.reset();
  };
  // A bad amount is sent as typed and the server's validation names it.
  const amount = (form: FormData, name: string) => toMinor(textOf(form, name)) ?? '';

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <PageHeader title="Plans and packs" />
      <section className="flex flex-col items-start gap-3">
        <h2 className="text-sm font-semibold">Plans</h2>
        <Button
          onClick={() => {
            setAdding('plan');
          }}
        >
          New plan version
        </Button>
        {plans.isError ? <p className="text-sm text-red-600">Plans could not be loaded.</p> : null}
        {plans.data?.data
          .filter((plan) => plan.isCurrent)
          .map((plan) => (
            <div key={plan.id} className={`${CARD} self-stretch`}>
              <p className="font-medium">
                {plan.name} (version {plan.version}){plan.isActive ? '' : ' · not on sale'}
              </p>
              <p>
                {plan.limits.leadUnlocks} lead unlocks, {plan.limits.activeListings} listings
              </p>
              {plan.prices.map((p) => (
                <p key={p.id}>
                  {money(p.amount)} {p.interval}
                </p>
              ))}
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setPricing(plan);
                  }}
                >
                  New price
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    toggle.mutate(plan);
                  }}
                >
                  {plan.isActive ? 'Stop selling' : 'Sell again'}
                </Button>
              </div>
            </div>
          ))}
      </section>
      <section className="flex flex-col items-start gap-3">
        <h2 className="text-sm font-semibold">Point packs</h2>
        <Button
          onClick={() => {
            setAdding('pack');
          }}
        >
          New pack
        </Button>
        <ul aria-label="Point packs" className="flex flex-col gap-2 self-stretch">
          {packs.data?.data.map((pack) => (
            <li key={pack.id} className={CARD}>
              <p>
                {pack.points} points for {money(pack.price)}
                {pack.isActive ? '' : ' · retired'}
              </p>
              {pack.isActive ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    retire.mutate(pack.id);
                  }}
                >
                  Retire
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <FormDialog
        open={adding === 'plan'}
        title="New plan version"
        onClose={close}
        onSubmit={(form) => {
          addPlan.mutate(
            {
              code: textOf(form, 'code'),
              name: textOf(form, 'name'),
              accountTypes: form.getAll('accountTypes'),
              limits: {
                leadUnlocks: Number(textOf(form, 'leadUnlocks')),
                activeListings: Number(textOf(form, 'activeListings')),
              },
              prices: [{ interval: 'monthly', amount: amount(form, 'price') }],
            },
            { onSuccess: close },
          );
        }}
        pending={addPlan.isPending}
        error={addPlan.error}
      >
        <TextField label="Code" name="code" hint="An existing code makes its next version" />
        <TextField label="Name" name="name" />
        <fieldset className="flex flex-col gap-1 text-sm">
          <legend className="font-medium">For</legend>
          {ACCOUNT_TYPES.map((type) => (
            <label key={type} className="flex items-center gap-2">
              <input type="checkbox" name="accountTypes" value={type} defaultChecked />
              {type.replaceAll('_', ' ')}
            </label>
          ))}
        </fieldset>
        <TextField label="Lead unlocks a month" name="leadUnlocks" type="number" />
        <TextField label="Active listings" name="activeListings" type="number" />
        <TextField label="Monthly price (₹, GST included)" name="price" inputMode="decimal" />
      </FormDialog>
      <FormDialog
        open={pricing !== null}
        title={`New price for ${pricing?.name ?? ''}`}
        onClose={close}
        onSubmit={(form) => {
          if (pricing === null) return;
          addPrice.mutate({ id: pricing.id, amount: amount(form, 'price') }, { onSuccess: close });
        }}
        pending={addPrice.isPending}
        error={addPrice.error}
      >
        <TextField label="Monthly price (₹, GST included)" name="price" inputMode="decimal" />
      </FormDialog>
      <FormDialog
        open={adding === 'pack'}
        title="New point pack"
        onClose={close}
        onSubmit={(form) => {
          addPack.mutate(
            { points: Number(textOf(form, 'points')), price: amount(form, 'price') },
            { onSuccess: close },
          );
        }}
        pending={addPack.isPending}
        error={addPack.error}
      >
        <TextField label="Points" name="points" type="number" />
        <TextField label="Price (₹, GST included)" name="price" inputMode="decimal" />
      </FormDialog>
    </div>
  );
}
