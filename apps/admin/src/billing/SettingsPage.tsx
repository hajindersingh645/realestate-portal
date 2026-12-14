import { api, Button, FormError, PageHeader, textOf } from '@hanu/web-kit';
import { useState, type SubmitEvent } from 'react';
import { useBillingChange, useSettings } from './billing-api';
import { fromMinor, toMinor } from './money';

const LABELS = new Map([
  ['requirement.fee', 'Requirement posting fee (₹)'],
  ['points.unlockCost', 'Points for an extra lead unlock'],
  ['points.listingCost', 'Points for an extra listing'],
  ['points.validityMonths', 'Months bought points stay valid'],
  ['subscription.renewalMode', 'Renewal mode'],
  ['tax', 'GST (JSON)'],
  ['seller.registrations', 'Seller registrations on invoices (JSON)'],
]);
const NUMBERS = new Set(['points.unlockCost', 'points.listingCost', 'points.validityMonths']);
const INPUT = 'w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm';

/** The stored value as text, and the text back as a value; a bad one is refused by the server. */
function show(key: string, value: unknown): string {
  if (key === 'requirement.fee') return fromMinor(String(value));
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}
function read(key: string, text: string): unknown {
  if (key === 'requirement.fee') return toMinor(text) ?? text;
  if (NUMBERS.has(key)) return Number(text);
  if (key === 'subscription.renewalMode') return text;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

interface SettingFormProps {
  name: string;
  value: unknown;
}

function SettingForm({ name, value }: SettingFormProps) {
  const [text, setText] = useState(() => show(name, value));
  const save = useBillingChange('Setting saved', (next: unknown) =>
    api(`/billing/admin/settings/${name}`, { method: 'PUT', body: { value: next } }),
  );
  const label = LABELS.get(name) ?? name;
  const change = (e: { target: { value: string } }) => {
    setText(e.target.value);
  };
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate(read(name, textOf(new FormData(event.currentTarget), name)));
  }

  return (
    <form onSubmit={submit} className="flex flex-col items-start gap-2">
      <label htmlFor={name} className="text-sm font-medium">
        {label}
      </label>
      {name === 'subscription.renewalMode' ? (
        <select id={name} name={name} value={text} onChange={change} className={INPUT}>
          <option value="manual">Manual</option>
          <option value="auto">Automatic</option>
        </select>
      ) : name === 'tax' || name === 'seller.registrations' ? (
        <textarea
          id={name}
          name={name}
          rows={name === 'tax' ? 4 : 14}
          value={text}
          onChange={change}
          className={`${INPUT} font-mono`}
        />
      ) : (
        <input id={name} name={name} value={text} onChange={change} className={INPUT} />
      )}
      <FormError error={save.error} />
      <Button
        type="submit"
        variant="secondary"
        loading={save.isPending}
        aria-label={`Save ${label}`}
      >
        Save
      </Button>
    </form>
  );
}

export function SettingsPage() {
  const settings = useSettings();

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <PageHeader title="Billing settings" />
      {settings.isError ? (
        <p className="text-sm text-red-600">Settings could not be loaded.</p>
      ) : null}
      {settings.data?.data.map((s) => (
        <SettingForm key={s.key} name={s.key} value={s.value} />
      ))}
    </div>
  );
}
