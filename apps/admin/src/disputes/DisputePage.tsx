import { Button, FormError, PageHeader, Select, TextField, textOf, useCan } from '@hanu/web-kit';
import type { SubmitEvent } from 'react';
import { Link, useParams } from 'react-router';
import { formatDateTime } from '../access/access-api';
import { PATHS } from '../paths';
import { useDispute, useDisputeAction } from './disputes-api';
import { useLookupLabels } from './useLookupLabels';

/** One dispute: what the professional said, how far the lead got, the case notes and the decision. */
export function DisputePage() {
  const id = useParams().id ?? '';
  const dispute = useDispute(id);
  const take = useDisputeAction(id, 'take', 'You are now on this dispute');
  const note = useDisputeAction(id, 'entries', 'Note added');
  const decide = useDisputeAction(id, 'decide', 'Dispute decided');
  const canDecide = useCan('admin.lead.dispute.decide');
  const reasons = useLookupLabels('dispute_reason');
  const actions = useLookupLabels('dispute_action');
  const outcomes = useLookupLabels('dispute_outcome');
  const d = dispute.data;
  const pending = d !== undefined && (d.status === 'open' || d.status === 'investigating');

  function addNote(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = event.currentTarget;
    const form = new FormData(target);
    const text = textOf(form, 'note').trim();
    note.mutate(
      { actionCode: textOf(form, 'action'), ...(text === '' ? {} : { note: text }) },
      {
        onSuccess: () => {
          target.reset();
        },
      },
    );
  }

  function saveDecision(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    decide.mutate({ outcomeCode: textOf(form, 'outcome'), note: textOf(form, 'reason').trim() });
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4 text-sm">
      <Link to={PATHS.disputes} className="text-zinc-500 hover:text-zinc-800">
        ← Disputes
      </Link>
      <PageHeader title="Dispute" />
      {dispute.isError ? <p className="text-red-600">This dispute could not be loaded.</p> : null}
      {d === undefined ? null : (
        <>
          <section className="flex flex-col gap-1">
            <p>
              <span className="font-medium">{reasons.label(d.reasonCode)}</span> · {d.status} ·
              raised {formatDateTime(d.createdAt)}
            </p>
            {d.detail === null ? null : <p className="whitespace-pre-line">{d.detail}</p>}
            <p className="text-zinc-600">
              Unlocked {formatDateTime(d.unlockedAt)} · unlock {d.unlockStatus} ·{' '}
              <Link to={PATHS.requirement(d.requirementId)} className="underline">
                requirement
              </Link>
            </p>
            {d.buyerFakeCount > 0 ? (
              <p className="font-medium text-amber-700">
                This buyer has {d.buyerFakeCount} requirement(s) marked fake before.
              </p>
            ) : null}
            {d.decisionNote === null ? null : (
              <p>
                Decision: {outcomes.label(d.outcomeCode ?? '')} · {d.decisionNote}
              </p>
            )}
          </section>
          <section className="flex flex-col gap-1">
            <h2 className="font-semibold">Lead progress</h2>
            <ul aria-label="Lead progress">
              {d.stages.map((s) => (
                <li key={`${s.stage}-${s.createdAt}`}>
                  {s.stage.replaceAll('_', ' ')} · {formatDateTime(s.createdAt)}
                  {s.note === null ? '' : ` · ${s.note}`}
                </li>
              ))}
            </ul>
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="font-semibold">Case notes</h2>
            <ul aria-label="Case notes">
              {d.entries.map((e) => (
                <li key={`${e.actionCode}-${e.createdAt}`}>
                  {actions.label(e.actionCode)} · {formatDateTime(e.createdAt)}
                  {e.note === null ? '' : ` · ${e.note}`}
                </li>
              ))}
            </ul>
            {d.status === 'open' ? (
              <Button
                variant="secondary"
                loading={take.isPending}
                onClick={() => {
                  take.mutate({});
                }}
              >
                Start investigating
              </Button>
            ) : null}
            {d.status === 'investigating' ? (
              <form onSubmit={addNote} className="flex flex-col gap-2">
                <FormError error={note.error} />
                <Select
                  label="What did you do?"
                  name="action"
                  required
                  options={actions.options.map((a) => ({ value: a.code, label: a.label }))}
                />
                <TextField label="Note (optional)" name="note" maxLength={1000} />
                <Button type="submit" variant="secondary" loading={note.isPending}>
                  Add note
                </Button>
              </form>
            ) : null}
          </section>
          {pending && canDecide ? (
            <form onSubmit={saveDecision} className="flex flex-col gap-2">
              <h2 className="font-semibold">Decide</h2>
              <FormError error={decide.error} />
              <Select
                label="Outcome"
                name="outcome"
                required
                placeholder="Choose an outcome"
                options={outcomes.options.map((o) => ({ value: o.code, label: o.label }))}
              />
              <TextField
                label="Reason (shown to the professional)"
                name="reason"
                required
                minLength={3}
                maxLength={1000}
              />
              <Button type="submit" loading={decide.isPending}>
                Save decision
              </Button>
            </form>
          ) : null}
        </>
      )}
    </div>
  );
}
