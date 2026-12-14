import { beforeEach, expect, test, vi } from 'vitest';
import { testApp } from '../../test/app.js';
import * as service from './disputes.service.js';

vi.mock('./disputes.service.js');

beforeEach(() => {
  vi.resetAllMocks();
});

const ID = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01';
const url = `/lead/my-leads/${ID}/dispute`;

test('POST dispute, without lead.manage_pipeline, returns 403', async () => {
  const { app, headers } = await testApp(['lead.unlock'], { acc: ID });

  const res = await app.inject({ method: 'POST', url, headers, payload: { reasonCode: 'x' } });

  expect(res.statusCode).toBe(403);
});

test.each([{}, { reasonCode: '' }, { reasonCode: 'wrong_number', detail: 'x'.repeat(1001) }])(
  'POST dispute, with body %j, returns 400',
  async (payload) => {
    const { app, headers } = await testApp(['lead.manage_pipeline'], { acc: ID });

    const res = await app.inject({ method: 'POST', url, headers, payload });

    expect(res.statusCode).toBe(400);
    expect(service.raiseDispute).not.toHaveBeenCalled();
  },
);

test('POST dispute, with a reason, passes the caller and the lead id', async () => {
  const { app, headers } = await testApp(['lead.manage_pipeline'], { acc: ID });
  vi.mocked(service.raiseDispute).mockResolvedValue({
    unlockId: ID,
    stage: 'new',
    events: [],
    notes: [],
    dispute: null,
  });

  const res = await app.inject({
    method: 'POST',
    url,
    headers,
    payload: { reasonCode: 'wrong_number' },
  });

  expect(res.statusCode).toBe(200);
  expect(vi.mocked(service.raiseDispute).mock.calls[0]?.slice(2)).toEqual([
    expect.objectContaining({ accountId: ID }),
    ID,
    { reasonCode: 'wrong_number' },
  ]);
});

test.each([
  ['GET', `/lead/admin/disputes`],
  ['GET', `/lead/admin/disputes/${ID}`],
  ['POST', `/lead/admin/disputes/${ID}/take`],
  ['POST', `/lead/admin/disputes/${ID}/entries`],
] as const)('%s %s, without admin.lead.moderate, returns 403', async (method, url) => {
  const { app, headers } = await testApp(['lead.manage_pipeline']);

  const res = await app.inject({ method, url, headers, payload: { actionCode: 'note' } });

  expect(res.statusCode).toBe(403);
});

test('POST decide, with admin.lead.moderate only, returns 403', async () => {
  const { app, headers } = await testApp(['admin.lead.moderate']);

  const res = await app.inject({
    method: 'POST',
    url: `/lead/admin/disputes/${ID}/decide`,
    headers,
    payload: { outcomeCode: 'genuine', note: 'Buyer confirmed' },
  });

  expect(res.statusCode).toBe(403);
  expect(service.decideDispute).not.toHaveBeenCalled();
});

test.each([{ outcomeCode: 'genuine' }, { outcomeCode: 'genuine', note: '  ' }])(
  'POST decide, with body %j, returns 400',
  async (payload) => {
    const { app, headers } = await testApp(['admin.lead.dispute.decide']);

    const res = await app.inject({
      method: 'POST',
      url: `/lead/admin/disputes/${ID}/decide`,
      headers,
      payload,
    });

    expect(res.statusCode).toBe(400);
  },
);

test('GET /lead/admin/disputes, with a bad status, returns 400', async () => {
  const { app, headers } = await testApp(['admin.lead.moderate']);

  const res = await app.inject({ method: 'GET', url: '/lead/admin/disputes?status=x', headers });

  expect(res.statusCode).toBe(400);
});
