import { Button, Dialog, FormError, Select, TextField, textOf } from '@hanu/web-kit';
import { useState, type SubmitEvent } from 'react';
import { useReference } from '../api';
import { useLead, useLeadChange } from './leads-api';

interface LeadProgressProps {
  unlockId: string;
  buyerName: string;
  onClose: () => void;
}

const STAGES = [
  'new',
  'contacted',
  'interested',
  'site_visit',
  'negotiation',
  'closed',
  'lost',
] as const;

/** `site_visit` → `Site visit`. */
function words(code: string): string {
  const text = code.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Where one lead has got to: move it forward, and keep private notes on it. */
export function LeadProgress({ unlockId, buyerName, onClose }: LeadProgressProps) {
  const lead = useLead(unlockId);
  const move = useLeadChange(unlockId, 'stage');
  const addNote = useLeadChange(unlockId, 'notes');
  const reference = useReference();
  const [next, setNext] = useState('');
  const reasons = (reference.data?.lookups ?? []).filter((l) => l.group === 'lost_reason');
  const stage = lead.data?.stage ?? 'new';
  const final = stage === 'closed' || stage === 'lost';
  const later = STAGES.slice(STAGES.findIndex((s) => s === stage) + 1);

  function saveStage(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const note = textOf(form, 'note').trim();
    const target = event.currentTarget;
    move.mutate(
      {
        stage: next,
        ...(next === 'lost' ? { lostReasonCode: textOf(form, 'reason') } : {}),
        ...(note === '' ? {} : { note }),
      },
      {
        onSuccess: () => {
          setNext('');
          target.reset();
        },
      },
    );
  }

  function saveNote(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = event.currentTarget;
    const body = textOf(new FormData(target), 'body').trim();
    if (body === '') return;
    addNote.mutate(
      { body },
      {
        onSuccess: () => {
          target.reset();
        },
      },
    );
  }

  return (
    <Dialog open title={buyerName} onClose={onClose}>
      <div className="flex flex-col gap-5 text-sm">
        {lead.isError ? <p className="text-red-600">This lead could not be loaded.</p> : null}
        <p>
          Stage: <span className="font-medium">{words(stage)}</span>
        </p>
        <ul aria-label="Progress" className="flex flex-col gap-1">
          {lead.data?.events.map((e) => (
            <li key={e.stage}>
              {[words(e.stage), e.lostReasonCode?.replaceAll('_', ' '), e.note]
                .filter(Boolean)
                .join(' · ')}
            </li>
          ))}
        </ul>
        {final || lead.data === undefined ? null : (
          <form onSubmit={saveStage} className="flex flex-col gap-3">
            <FormError error={move.error} />
            <Select
              label="Move to"
              name="stage"
              placeholder="Choose a stage"
              value={next}
              onChange={(e) => {
                setNext(e.target.value);
              }}
              options={later.map((s) => ({ value: s, label: words(s) }))}
            />
            {next === 'lost' ? (
              <Select
                label="Why was it lost?"
                name="reason"
                options={reasons.map((r) => ({ value: r.code, label: r.label }))}
              />
            ) : null}
            <TextField label="What happened (optional)" name="note" maxLength={500} />
            <Button type="submit" disabled={next === ''} loading={move.isPending}>
              Save stage
            </Button>
          </form>
        )}
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold">Private notes</h3>
          <ul aria-label="Notes" className="flex flex-col gap-1">
            {lead.data?.notes.map((n) => (
              <li key={n.id} className="whitespace-pre-line">
                {n.body}
              </li>
            ))}
          </ul>
          <form onSubmit={saveNote} className="flex flex-col gap-2">
            <FormError error={addNote.error} />
            <TextField label="Add a note" name="body" maxLength={2000} />
            <Button type="submit" variant="secondary" loading={addNote.isPending}>
              Add note
            </Button>
          </form>
        </section>
      </div>
    </Dialog>
  );
}
