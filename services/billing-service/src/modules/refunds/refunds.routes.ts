import { actorOf, ErrorBody, type App, type Orm } from '@hanu/service-kit';
import * as s from './refunds.schemas.js';
import { listRefunds, requestRefund, type RefundsConfig } from './refunds.service.js';

const errors = {
  400: ErrorBody,
  401: ErrorBody,
  403: ErrorBody,
  404: ErrorBody,
  409: ErrorBody,
  503: ErrorBody,
};

/** Staff give money back on a paid order; the credit note follows when the gateway confirms. */
export function registerRefundRoutes(
  app: App,
  deps: { orm: Orm; config: RefundsConfig; serviceName: string },
): void {
  const em = () => deps.orm.em.fork();

  app.get(
    '/admin/orders/:id/refunds',
    {
      config: { permission: 'admin.billing.manage' },
      schema: { params: s.Params, response: { 200: s.Refunds, ...errors } },
    },
    async (request) => ({ data: await listRefunds(em(), request.params.id) }),
  );
  app.post(
    '/admin/orders/:id/refunds',
    {
      config: { permission: 'admin.billing.refund' },
      schema: { params: s.Params, body: s.RefundBody, response: { 200: s.Refunds, ...errors } },
    },
    async (request) => ({
      data: await requestRefund(
        em(),
        deps.config,
        actorOf(request, deps.serviceName),
        request.params.id,
        request.body,
      ),
    }),
  );
}
