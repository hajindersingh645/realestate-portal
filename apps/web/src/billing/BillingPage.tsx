import { apiBlob, Button, PageHeader, toast, useCan } from '@hanu/web-kit';
import { useState } from 'react';
import { useReference } from '../api';
import { formatMoney } from '../requirements/requirements-api';
import {
  useCancelMandate,
  useInvoices,
  useMandate,
  usePacks,
  usePlans,
  useWallet,
  type Invoice,
} from './billing-api';
import { CheckoutDialog, type Purchase } from './CheckoutDialog';

const CARD = 'flex flex-col items-start gap-2 rounded-lg border border-zinc-200 p-4 text-sm';

async function download(invoice: Invoice): Promise<void> {
  try {
    const url = URL.createObjectURL(await apiBlob(`/billing/invoices/${invoice.id}/pdf`));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${invoice.number.replaceAll('/', '-')}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  } catch {
    toast.error('The invoice could not be downloaded');
  }
}

/** The plan and points of a professional account, what is on sale, and every invoice. */
export function BillingPage() {
  // Buyers pay posting fees only: they see invoices, not plans.
  const professional = useCan('lead.unlock');
  const wallet = useWallet(professional);
  const plans = usePlans();
  const packs = usePacks();
  const invoices = useInvoices();
  const mandate = useMandate(professional);
  const cancel = useCancelMandate();
  const reference = useReference();
  const [buying, setBuying] = useState<{ purchase: Purchase; title: string } | null>(null);
  const currency = reference.data?.platform.currency ?? 'INR';
  const locale = reference.data?.platform.locale ?? 'en-IN';
  const money = (amount: string) => formatMoney(amount, currency, locale);
  const day = (at: string) => new Date(at).toLocaleDateString(locale);
  const sub = wallet.data?.subscription;

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <PageHeader title="Billing" />
      {professional ? (
        <>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">Your plan</h2>
            {wallet.isError ? (
              <p className="text-sm text-red-600">Your plan could not be loaded.</p>
            ) : null}
            {wallet.data === undefined ? null : (
              <div className={CARD}>
                {sub === null || sub === undefined ? (
                  <p>You have no active plan.</p>
                ) : (
                  <>
                    <p className="font-medium">
                      {sub.planName}, until {day(sub.periodEnd)}
                    </p>
                    <p>
                      {sub.leadUnlocksLeft} of {sub.leadUnlocks} lead unlocks left
                    </p>
                    <p>{sub.activeListings} listings included</p>
                  </>
                )}
                <p>{wallet.data.balance} points</p>
                {mandate.data?.active === true ? (
                  <>
                    <p>Renews automatically.</p>
                    <Button
                      variant="secondary"
                      loading={cancel.isPending}
                      onClick={() => {
                        cancel.mutate();
                      }}
                    >
                      Stop automatic renewal
                    </Button>
                  </>
                ) : null}
              </div>
            )}
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">Plans and points</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {plans.data?.data.flatMap((plan) =>
                plan.prices.map((price) => (
                  <div key={price.id} className={CARD}>
                    <p className="font-medium">
                      {plan.name}: {money(price.amount)} {price.interval}
                    </p>
                    <p>
                      {plan.limits.leadUnlocks} lead unlocks, {plan.limits.activeListings} listings
                    </p>
                    <Button
                      onClick={() => {
                        setBuying({
                          purchase: { type: 'subscription', planPriceId: price.id },
                          title: `Buy ${plan.name}`,
                        });
                      }}
                    >
                      Buy {plan.name}
                    </Button>
                  </div>
                )),
              )}
              {packs.data?.data.map((pack) => (
                <div key={pack.id} className={CARD}>
                  <p className="font-medium">
                    {pack.points} points: {money(pack.price)}
                  </p>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setBuying({
                        purchase: { type: 'point_pack', packId: pack.id },
                        title: `Buy ${String(pack.points)} points`,
                      });
                    }}
                  >
                    Buy {pack.points} points
                  </Button>
                </div>
              ))}
            </div>
          </section>
        </>
      ) : null}
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">Invoices</h2>
        {invoices.isError ? (
          <p className="text-sm text-red-600">Your invoices could not be loaded.</p>
        ) : null}
        {invoices.data?.data.length === 0 ? (
          <p className="text-sm text-zinc-600">No invoices yet.</p>
        ) : null}
        <ul aria-label="Invoices" className="flex flex-col gap-2">
          {invoices.data?.data.map((invoice) => (
            <li
              key={invoice.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 p-3 text-sm"
            >
              <span>
                {invoice.kind === 'credit_note' ? 'Credit note ' : ''}
                {invoice.number} · {day(invoice.issuedAt)} · {money(invoice.total)}
              </span>
              {invoice.ready ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    void download(invoice);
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
      </section>
      {buying === null ? null : (
        <CheckoutDialog
          purchase={buying.purchase}
          title={buying.title}
          offerAutoRenew={
            buying.purchase.type === 'subscription' && mandate.data?.available === true
          }
          onClose={() => {
            setBuying(null);
          }}
        />
      )}
    </div>
  );
}
