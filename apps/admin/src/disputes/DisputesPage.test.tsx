import { useSession } from '@hanu/web-kit';
import { fakeToken, http, HttpResponse, server, TEST_USER } from '@hanu/web-kit/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { renderApp } from '../test/render';

const ID = 'd1';
const lookup = (group: string, code: string, label: string) => ({ group, code, label });
const CASE = {
  id: ID,
  unlockId: 'u1',
  requirementId: 'r1',
  accountId: 'a1',
  reasonCode: 'wrong_number',
  status: 'investigating',
  parentDisputeId: null,
  createdAt: '2026-12-14T10:00:00.000Z',
  raisedByUserId: 'p1',
  detail: 'Number is switched off',
  outcomeCode: null,
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  unlockStatus: 'active',
  unlockedAt: '2026-12-13T10:00:00.000Z',
  buyerFakeCount: 2,
  entries: [],
  stages: [],
};

function signIn(perms: string[]) {
  useSession.getState().signIn({ accessToken: fakeToken(perms), user: TEST_USER });
  server.use(
    http.get('/api/v1/catalog/reference', () =>
      HttpResponse.json({
        locations: [],
        lookups: [
          lookup('dispute_reason', 'wrong_number', 'Wrong number'),
          lookup('dispute_outcome', 'fake_buyer', 'Fake buyer, refund'),
        ],
      }),
    ),
    http.get(`/api/v1/lead/admin/disputes/${ID}`, () => HttpResponse.json(CASE)),
  );
}

test('dispute page, with the decide permission, sends the outcome and the reason', async () => {
  signIn(['admin.lead.moderate', 'admin.lead.dispute.decide']);
  let sent: unknown;
  server.use(
    http.post(`/api/v1/lead/admin/disputes/${ID}/decide`, async ({ request }) => {
      sent = await request.json();
      return HttpResponse.json({ ...CASE, status: 'approved' });
    }),
  );
  const user = userEvent.setup();
  renderApp(`/disputes/${ID}`);

  expect(await screen.findByText(/2 requirement\(s\) marked fake/)).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText('Outcome'), 'fake_buyer');
  await user.type(screen.getByLabelText('Reason (shown to the professional)'), 'Buyer unreachable');
  await user.click(screen.getByRole('button', { name: 'Save decision' }));

  expect(await screen.findByText('Dispute decided')).toBeInTheDocument();
  expect(sent).toEqual({ outcomeCode: 'fake_buyer', note: 'Buyer unreachable' });
});

test('dispute page, without the decide permission, shows no decision form', async () => {
  signIn(['admin.lead.moderate']);

  renderApp(`/disputes/${ID}`);

  expect(await screen.findByText('Number is switched off')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save decision' })).not.toBeInTheDocument();
});
