import { ErrorBody, UnauthorizedError, type App, type Orm } from '@hanu/service-kit';
import { listOrders } from './list.service.js';
import * as s from './orders.schemas.js';
import { createOrder, handleWebhook, verifyOrder, type OrdersConfig } from './orders.service.js';

const errors = {
  400: ErrorBody,
  401: ErrorBody,
  403: ErrorBody,
  404: ErrorBody,
  409: ErrorBody,
  503: ErrorBody,
};

export function registerOrderRoutes(app: App, deps: { orm: Orm; orders: OrdersConfig }): void {
  const em = () => deps.orm.em.fork();

  app.post(
    '/orders',
    {
      config: { permission: 'billing.purchase' },
      schema: {
        headers: s.OrderHeaders,
        body: s.OrderBody,
        response: { 201: s.Checkout, ...errors },
      },
    },
    async (request, reply) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      const checkout = await createOrder(
        em(),
        deps.orders,
        request.auth,
        request.headers['idempotency-key'],
        request.body,
      );
      return await reply.status(201).send(checkout);
    },
  );
  app.post(
    '/orders/:id/verify',
    {
      config: { permission: 'billing.purchase' },
      schema: {
        params: s.IdParams,
        body: s.VerifyBody,
        response: { 200: s.OrderStatus, ...errors },
      },
    },
    async (request) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      return await verifyOrder(em(), deps.orders, request.auth, request.params.id, request.body);
    },
  );

  app.get(
    '/admin/orders',
    {
      config: { permission: 'admin.billing.manage' },
      schema: { querystring: s.ListQuery, response: { 200: s.StaffOrders, ...errors } },
    },
    async (request) => await listOrders(em(), request.query.cursor),
  );

  // Its own scope: the signature covers the raw bytes, so this route's body is not parsed.
  void app.register((scope, _options, done) => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser(
      'application/json',
      { parseAs: 'string' },
      (_request, body, next) => {
        next(null, body);
      },
    );
    scope.post<{ Body: string; Headers: Record<string, string> }>(
      '/webhooks/razorpay',
      {
        config: { public: true },
        schema: { headers: s.WebhookHeaders, response: { 200: s.Received, ...errors } },
      },
      async (request) => ({
        result: await handleWebhook(em(), deps.orders, {
          body: request.body,
          signature: request.headers['x-razorpay-signature'] ?? '',
          eventId: request.headers['x-razorpay-event-id'] ?? '',
        }),
      }),
    );
    done();
  });
}
