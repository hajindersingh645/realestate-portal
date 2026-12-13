import {
  actorOf,
  ErrorBody,
  ForbiddenError,
  UnauthorizedError,
  type App,
  type Orm,
} from '@hanu/service-kit';
import * as s from './wallet.schemas.js';
import * as service from './wallet.service.js';

const ADMIN = 'admin.billing.manage';
const errors = { 400: ErrorBody, 401: ErrorBody, 403: ErrorBody, 409: ErrorBody };

/** The wallet, staff grants, and what lead and listing ask (`/internal`, refused by the gateway). */
export function registerWalletRoutes(app: App, deps: { orm: Orm; serviceName: string }): void {
  const em = () => deps.orm.em.fork();

  app.post(
    '/internal/charges',
    {
      config: { public: true },
      schema: { body: s.ChargeBody, response: { 200: s.ChargeResult, ...errors } },
    },
    async (request) => await service.charge(em(), request.body),
  );
  app.post(
    '/internal/charges/:key/refund',
    {
      config: { public: true },
      schema: { params: s.KeyParams, response: { 200: s.ChargeResult, ...errors } },
    },
    async (request) => await service.refundCharge(em(), request.params.key),
  );
  app.get(
    '/internal/entitlements/:accountId',
    {
      config: { public: true },
      schema: { params: s.AccountParams, response: { 200: s.Entitlements, ...errors } },
    },
    async (request) => await service.getEntitlements(em(), request.params.accountId),
  );

  app.get(
    '/wallet',
    {
      config: { permission: 'billing.purchase' },
      schema: { response: { 200: s.Wallet, ...errors } },
    },
    async (request) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      const { accountId } = request.auth;
      if (accountId === undefined) throw new ForbiddenError('Only an account has a wallet');
      return await service.getWallet(em(), accountId);
    },
  );
  app.get(
    '/admin/accounts/:accountId/wallet',
    {
      config: { permission: ADMIN },
      schema: { params: s.AccountParams, response: { 200: s.Wallet, ...errors } },
    },
    async (request) => await service.getWallet(em(), request.params.accountId),
  );
  app.post(
    '/admin/accounts/:accountId/points',
    {
      config: { permission: ADMIN },
      schema: {
        params: s.AccountParams,
        body: s.GrantBody,
        response: { 200: s.Wallet, ...errors },
      },
    },
    async (request) =>
      await service.grantPoints(
        em(),
        actorOf(request, deps.serviceName),
        request.params.accountId,
        request.body,
      ),
  );
}
