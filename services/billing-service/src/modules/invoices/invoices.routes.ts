import {
  ErrorBody,
  UnauthorizedError,
  type App,
  type BlobStore,
  type Orm,
} from '@hanu/service-kit';
import type { FastifyReply } from 'fastify';
import * as s from './invoices.schemas.js';
import { getInvoiceFile, listInvoices, type Owner } from './invoices.service.js';

const ADMIN = 'admin.billing.manage';
const errors = { 400: ErrorBody, 401: ErrorBody, 403: ErrorBody, 404: ErrorBody, 409: ErrorBody };

export function registerInvoiceRoutes(app: App, deps: { orm: Orm; blob: BlobStore }): void {
  const em = () => deps.orm.em.fork();

  const download = async (reply: FastifyReply, owner: Owner, id: string) => {
    const file = await getInvoiceFile(em(), deps.blob, owner, id);
    return await reply
      .header('content-type', 'application/pdf')
      .header(
        'content-disposition',
        `attachment; filename="${file.number.replaceAll('/', '-')}.pdf"`,
      )
      .send(file.bytes);
  };

  app.get(
    '/invoices',
    {
      config: { permission: 'billing.purchase' },
      schema: { querystring: s.ListQuery, response: { 200: s.InvoiceList, ...errors } },
    },
    async (request) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      return await listInvoices(em(), request.auth, request.query.cursor);
    },
  );
  app.get(
    '/invoices/:id/pdf',
    {
      config: { permission: 'billing.purchase' },
      schema: { params: s.IdParams, response: errors },
    },
    async (request, reply) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      return await download(reply, request.auth, request.params.id);
    },
  );

  app.get(
    '/admin/invoices',
    {
      config: { permission: ADMIN },
      schema: { querystring: s.ListQuery, response: { 200: s.InvoiceList, ...errors } },
    },
    async (request) => await listInvoices(em(), null, request.query.cursor),
  );
  app.get(
    '/admin/invoices/:id/pdf',
    { config: { permission: ADMIN }, schema: { params: s.IdParams, response: errors } },
    async (request, reply) => await download(reply, null, request.params.id),
  );
}
