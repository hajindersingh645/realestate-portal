import { screen } from '@testing-library/react';
import { http, HttpResponse, server } from '@hanu/web-kit/testing';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { account, requirement, signedIn } from '../test/fixtures';
import { renderApp } from '../test/render';

test('MyLeads, for a professional, lists unlocked buyers with a tap-to-call number', async () => {
  signedIn(['profile.manage', 'lead.unlock'], 'professional');
  server.use(
    http.get('/api/v1/accounts/me', () => HttpResponse.json(account({ status: 'approved' }))),
    http.get('/api/v1/lead/my-leads', () =>
      HttpResponse.json({
        data: [
          {
            ...requirement(),
            unlockId: 'u1',
            unlockedAt: 'x',
            buyer: { name: 'Asha', phone: '+919815012345' },
          },
        ],
        nextCursor: null,
      }),
    ),
  );

  renderApp('/leads');

  expect(await screen.findByText('Asha')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '+919815012345' })).toHaveAttribute(
    'href',
    'tel:+919815012345',
  );
  expect(screen.getByText(/Buy Flat in Sector 70/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'My leads' })).toBeInTheDocument();
});

test('Progress shows the stage and records the next one', async () => {
  signedIn(['lead.unlock', 'lead.manage_pipeline'], 'professional');
  let sent: unknown;
  const timeline = { unlockId: 'u1', stage: 'new', events: [], notes: [] };
  server.use(
    http.get('/api/v1/accounts/me', () => HttpResponse.json(account({ status: 'approved' }))),
    http.get('/api/v1/lead/my-leads', () =>
      HttpResponse.json({
        data: [
          {
            ...requirement(),
            unlockId: 'u1',
            unlockedAt: 'x',
            buyer: { name: 'Asha', phone: '+919815012345' },
          },
        ],
        nextCursor: null,
      }),
    ),
    http.get('/api/v1/lead/my-leads/u1', () => HttpResponse.json(timeline)),
    http.post('/api/v1/lead/my-leads/u1/stage', async ({ request }) => {
      sent = await request.json();
      return HttpResponse.json({ ...timeline, stage: 'contacted' });
    }),
  );
  const user = userEvent.setup();
  renderApp('/leads');

  const [progress] = await screen.findAllByRole('button', { name: 'Progress' });
  if (progress === undefined) throw new Error('no Progress button');
  await user.click(progress);
  await user.selectOptions(await screen.findByLabelText('Move to'), 'contacted');
  await user.click(screen.getByRole('button', { name: 'Save stage' }));

  expect(await screen.findByText('Contacted', { selector: 'span' })).toBeInTheDocument();
  expect(sent).toEqual({ stage: 'contacted' });
});

test('Progress, with no dispute yet, reports a problem and shows it waiting', async () => {
  signedIn(['lead.unlock', 'lead.manage_pipeline'], 'professional');
  let sent: unknown;
  const timeline = { unlockId: 'u1', stage: 'new', events: [], notes: [], dispute: null };
  server.use(
    http.get('/api/v1/accounts/me', () => HttpResponse.json(account({ status: 'approved' }))),
    http.get('/api/v1/lead/my-leads', () =>
      HttpResponse.json({
        data: [
          {
            ...requirement(),
            unlockId: 'u1',
            unlockedAt: 'x',
            buyer: { name: 'Asha', phone: '+91' },
          },
        ],
        nextCursor: null,
      }),
    ),
    http.get('/api/v1/lead/my-leads/u1', () => HttpResponse.json(timeline)),
    http.post('/api/v1/lead/my-leads/u1/dispute', async ({ request }) => {
      sent = await request.json();
      return HttpResponse.json({
        ...timeline,
        dispute: {
          status: 'open',
          reasonCode: 'wrong_number',
          detail: null,
          decisionNote: null,
          createdAt: 'x',
        },
      });
    }),
  );
  const user = userEvent.setup();
  renderApp('/leads');

  await user.click(await screen.findByRole('button', { name: 'Progress' }));
  await user.selectOptions(await screen.findByLabelText('What is wrong?'), 'wrong_number');
  await user.click(screen.getByRole('button', { name: 'Report problem' }));

  expect(await screen.findByText('Waiting for review')).toBeInTheDocument();
  expect(sent).toEqual({ reasonCode: 'wrong_number' });
});
