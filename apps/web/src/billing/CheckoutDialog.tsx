import { api, FormDialog, Select, TextField, textOf, toast } from '@hanu/web-kit';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { BILLING_KEY } from './billing-api';
import { pay, type Checkout } from './razorpay';

export type Purchase =
  | { type: 'subscription'; planPriceId: string }
  | { type: 'point_pack'; packId: string }
  | { type: 'requirement_fee'; requirementId: string };

interface CheckoutDialogProps {
  purchase: Purchase;
  title: string;
  /** Offer automatic renewal (subscriptions, while the platform allows it). */
  offerAutoRenew?: boolean;
  onClose: () => void;
}

/** Asks for the invoice details, then hands over to the payment window. Mounted per purchase. */
export function CheckoutDialog({
  purchase,
  title,
  offerAutoRenew = false,
  onClose,
}: CheckoutDialogProps) {
  const queryClient = useQueryClient();
  // One key per opened dialog: a double submit reaches the same order.
  const [key] = useState(() => crypto.randomUUID());
  const [renew, setRenew] = useState(false);
  const [paying, setPaying] = useState(false);
  const buy = useMutation({
    mutationFn: async (form: FormData) => {
      const gstin = textOf(form, 'gstin').trim();
      const checkout = await api<Checkout>('/billing/orders', {
        method: 'POST',
        headers: { 'idempotency-key': key },
        body: {
          ...purchase,
          billingDetails: {
            name: textOf(form, 'name').trim(),
            address: textOf(form, 'address').trim(),
            stateCode: textOf(form, 'stateCode').trim(),
            ...(gstin === '' ? {} : { gstin }),
          },
          ...(renew
            ? {
                autoRenew: {
                  method: textOf(form, 'method'),
                  email: textOf(form, 'email').trim(),
                  phone: textOf(form, 'phone').trim(),
                },
              }
            : {}),
        },
      });
      // Our dialog is modal, so it must be gone before the payment window can be used.
      setPaying(true);
      try {
        if (await pay(checkout)) toast.success('Payment received. It takes effect in a moment.');
      } catch {
        toast.error(
          'The payment could not be confirmed. If money left your account, it will show here shortly.',
        );
      }
      onClose();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: BILLING_KEY });
    },
  });

  return (
    <FormDialog
      open={!paying}
      title={title}
      onClose={onClose}
      onSubmit={(form) => {
        buy.mutate(form);
      }}
      pending={buy.isPending}
      error={buy.error}
      submitLabel="Continue to payment"
    >
      <TextField label="Name on invoice" name="name" required />
      <TextField label="Billing address" name="address" required />
      <TextField
        label="State code"
        name="stateCode"
        hint="Two digits, e.g. 03 for Punjab"
        required
      />
      <TextField label="GSTIN (optional)" name="gstin" />
      {offerAutoRenew ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={renew}
            onChange={(e) => {
              setRenew(e.target.checked);
            }}
          />
          Renew automatically
        </label>
      ) : null}
      {renew ? (
        <>
          <Select
            label="Pay renewals by"
            name="method"
            options={[
              { value: 'upi', label: 'UPI' },
              { value: 'card', label: 'Card' },
            ]}
          />
          <TextField label="Email" name="email" type="email" required />
          <TextField label="Mobile number" name="phone" type="tel" required />
        </>
      ) : null}
    </FormDialog>
  );
}
