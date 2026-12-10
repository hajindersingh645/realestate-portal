import { Plus, Trash2 } from 'lucide-react';
import { useId, useState, type SubmitEvent } from 'react';
import { Button, ConfirmDialog, FormError, TextField, textOf } from '@hanu/web-kit';
import { fieldErrors, useCatalogWrite } from '../catalog/catalog-api';
import type { SeoPage } from './types';

export interface SeoPageFormProps {
  categoryId: string;
  /** The city, or the locality when one is picked. */
  locationId: string;
  /** The saved override; absent when the page has none yet. */
  initial?: SeoPage;
}

const AREA =
  'rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20';
const MAX_FAQS = 20;

/** Title, text and FAQs that replace the template on one location page. */
export function SeoPageForm({ categoryId, locationId, initial }: SeoPageFormProps) {
  const ids = { intro: useId(), content: useId() };
  const [faqs, setFaqs] = useState(() =>
    (initial?.faqs ?? []).map((f) => ({ key: crypto.randomUUID(), ...f })),
  );
  const [removing, setRemoving] = useState(false);
  const save = useCatalogWrite('seo-pages', 'SEO page saved');
  const remove = useCatalogWrite('seo-pages', 'Override removed');
  const errors = fieldErrors(save.error, 'metaTitle');

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string): string | null => {
      const value = textOf(form, name).trim();
      return value === '' ? null : value;
    };
    save.mutate({
      method: 'PUT',
      body: {
        categoryId,
        locationId,
        enabled: form.get('enabled') === 'on',
        metaTitle: text('metaTitle'),
        metaDescription: text('metaDescription'),
        h1: text('h1'),
        intro: text('intro'),
        content: text('content'),
        faqs: faqs.map((f) => ({
          question: textOf(form, `q-${f.key}`).trim(),
          answer: textOf(form, `a-${f.key}`).trim(),
        })),
      },
    });
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      <FormError error={Object.keys(errors).length > 0 ? null : save.error} />
      <label className="flex items-center gap-2 text-sm text-zinc-700">
        <input type="checkbox" name="enabled" defaultChecked={initial?.enabled ?? true} />
        Use this text on the page (off: the template text shows)
      </label>
      <TextField
        label="Meta title"
        name="metaTitle"
        maxLength={70}
        defaultValue={initial?.metaTitle ?? ''}
        {...(errors.metaTitle === undefined ? {} : { error: errors.metaTitle })}
      />
      <TextField
        label="Meta description"
        name="metaDescription"
        maxLength={160}
        defaultValue={initial?.metaDescription ?? ''}
        {...(errors.metaDescription === undefined ? {} : { error: errors.metaDescription })}
      />
      <TextField
        label="Heading (H1)"
        name="h1"
        maxLength={120}
        defaultValue={initial?.h1 ?? ''}
        {...(errors.h1 === undefined ? {} : { error: errors.h1 })}
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.intro} className="text-sm font-medium text-zinc-700">
          Intro
        </label>
        <textarea
          id={ids.intro}
          name="intro"
          rows={3}
          maxLength={1000}
          defaultValue={initial?.intro ?? ''}
          className={AREA}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.content} className="text-sm font-medium text-zinc-700">
          Body (HTML)
        </label>
        <textarea
          id={ids.content}
          name="content"
          rows={10}
          maxLength={40000}
          defaultValue={initial?.content ?? ''}
          className={`${AREA} font-mono`}
        />
        <p className="text-xs text-zinc-500">
          Allowed: p, h2, h3, ul, ol, li, strong, em, br and https links. Anything else is removed
          when saved.
        </p>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium text-zinc-700">FAQs</legend>
        {faqs.map((f, i) => (
          <div key={f.key} className="flex items-start gap-2 rounded-lg border border-zinc-200 p-3">
            <div className="flex flex-1 flex-col gap-2">
              <TextField
                label={`Question ${String(i + 1)}`}
                name={`q-${f.key}`}
                maxLength={200}
                required
                defaultValue={f.question}
              />
              <TextField
                label={`Answer ${String(i + 1)}`}
                name={`a-${f.key}`}
                maxLength={1000}
                required
                defaultValue={f.answer}
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              aria-label={`Remove question ${String(i + 1)}`}
              onClick={() => {
                setFaqs(faqs.filter((x) => x.key !== f.key));
              }}
            >
              <Trash2 aria-hidden="true" className="size-4" />
            </Button>
          </div>
        ))}
        {faqs.length < MAX_FAQS && (
          <Button
            type="button"
            variant="secondary"
            className="self-start"
            onClick={() => {
              setFaqs([...faqs, { key: crypto.randomUUID(), question: '', answer: '' }]);
            }}
          >
            <Plus aria-hidden="true" className="size-4" /> Add question
          </Button>
        )}
      </fieldset>
      <div className="flex gap-2">
        <Button type="submit" loading={save.isPending}>
          Save
        </Button>
        {initial !== undefined && (
          <Button
            type="button"
            variant="danger"
            onClick={() => {
              setRemoving(true);
            }}
          >
            Remove override
          </Button>
        )}
      </div>
      {initial !== undefined && (
        <ConfirmDialog
          open={removing}
          title="Remove this override?"
          message="The page stays live and shows the template text again."
          confirmLabel="Remove"
          danger
          pending={remove.isPending}
          error={remove.error}
          onClose={() => {
            setRemoving(false);
            remove.reset();
          }}
          onConfirm={() => {
            remove.mutate({ path: `/${initial.id}`, method: 'DELETE' });
          }}
        />
      )}
    </form>
  );
}
