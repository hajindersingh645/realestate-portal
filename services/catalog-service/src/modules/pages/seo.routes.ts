import { actorOf, ErrorBody, type App, type Orm } from '@hanu/service-kit';
import { Type } from 'typebox';
import {
  ListSeoPagesQuery,
  SaveSeoPageBody,
  SeoPageAdminView,
  SeoPageList,
  SeoPageParams,
} from './seo.schemas.js';
import { deleteSeoPage, listSeoPages, saveSeoPage } from './seo.service.js';

const PERMISSION = 'admin.seo.manage';
const ERRORS = { 400: ErrorBody, 401: ErrorBody, 403: ErrorBody };

export function registerSeoRoutes(app: App, deps: { orm: Orm; serviceName: string }): void {
  const em = () => deps.orm.em.fork();

  app.get(
    '/admin/seo-pages',
    {
      config: { permission: PERMISSION },
      schema: { querystring: ListSeoPagesQuery, response: { 200: SeoPageList, ...ERRORS } },
    },
    async (request) => ({ data: await listSeoPages(em(), request.query) }),
  );

  app.put(
    '/admin/seo-pages',
    {
      config: { permission: PERMISSION },
      bodyLimit: 128 * 1024,
      schema: { body: SaveSeoPageBody, response: { 200: SeoPageAdminView, ...ERRORS } },
    },
    async (request) => await saveSeoPage(em(), request.body, actorOf(request, deps.serviceName)),
  );

  app.delete(
    '/admin/seo-pages/:id',
    {
      config: { permission: PERMISSION },
      schema: {
        params: SeoPageParams,
        response: { 204: Type.Null(), ...ERRORS, 404: ErrorBody },
      },
    },
    async (request, reply) => {
      await deleteSeoPage(em(), request.params.id, actorOf(request, deps.serviceName));
      return reply.status(204).send(null);
    },
  );
}
