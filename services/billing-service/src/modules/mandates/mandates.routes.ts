import {
  ErrorBody,
  ForbiddenError,
  UnauthorizedError,
  type App,
  type Orm,
} from '@hanu/service-kit';
import { Type } from 'typebox';
import { deleteGatewayToken } from '../../razorpay.js';
import type { RazorpayKeys } from '../../load-config.js';
import { cancelForAccount, mandateOf } from './mandates.service.js';

const Mandate = Type.Object({
  available: Type.Boolean(),
  active: Type.Boolean(),
  method: Type.Union([Type.String(), Type.Null()]),
});
const errors = { 401: ErrorBody, 403: ErrorBody };

export function registerMandateRoutes(app: App, deps: { orm: Orm; razorpay?: RazorpayKeys }): void {
  const em = () => deps.orm.em.fork();

  app.get(
    '/mandate',
    {
      config: { permission: 'billing.purchase' },
      schema: { response: { 200: Mandate, ...errors } },
    },
    async (request) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      return await mandateOf(em(), request.auth.accountId);
    },
  );
  app.delete(
    '/mandate',
    {
      config: { permission: 'billing.purchase' },
      schema: { response: { 200: Mandate, ...errors } },
    },
    async (request) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      const accountId = request.auth.accountId;
      if (accountId === undefined) throw new ForbiddenError('No professional account');
      const gone = await cancelForAccount(em(), accountId);
      // Our own cancel already stops renewal; telling the gateway is tidying up.
      for (const { customerId, tokenId } of gone) {
        if (tokenId === null || deps.razorpay === undefined) continue;
        try {
          await deleteGatewayToken(deps.razorpay, customerId, tokenId);
        } catch (error) {
          request.log.warn({ err: error }, 'gateway token not deleted');
        }
      }
      return await mandateOf(em(), accountId);
    },
  );
}
