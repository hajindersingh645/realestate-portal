import { beforeEach, expect, test, vi } from 'vitest';
import { testApp } from '../../test/app.js';
import * as service from './pipeline.service.js';

vi.mock('./pipeline.service.js');

beforeEach(() => {
  vi.resetAllMocks();
});

const ID = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01';

test.each([
  ['GET', `/lead/my-leads/${ID}`],
  ['POST', `/lead/my-leads/${ID}/stage`],
  ['POST', `/lead/my-leads/${ID}/notes`],
] as const)('%s %s, without lead.manage_pipeline, returns 403', async (method, url) => {
  const { app, headers } = await testApp(['lead.unlock'], { acc: ID });

  const res = await app.inject({ method, url, headers, payload: {} });

  expect(res.statusCode).toBe(403);
});

test.each([{ stage: 'new' }, { stage: 'won' }, {}])(
  'POST stage, with body %j, returns 400',
  async (payload) => {
    const { app, headers } = await testApp(['lead.manage_pipeline'], { acc: ID });

    const res = await app.inject({
      method: 'POST',
      url: `/lead/my-leads/${ID}/stage`,
      headers,
      payload,
    });

    expect(res.statusCode).toBe(400);
    expect(service.recordStage).not.toHaveBeenCalled();
  },
);

test('GET /lead/admin/requirements/:id/leads, without admin.lead.moderate, returns 403', async () => {
  const { app, headers } = await testApp(['lead.manage_pipeline']);

  const res = await app.inject({
    method: 'GET',
    url: `/lead/admin/requirements/${ID}/leads`,
    headers,
  });

  expect(res.statusCode).toBe(403);
});
