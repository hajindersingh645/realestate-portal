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
