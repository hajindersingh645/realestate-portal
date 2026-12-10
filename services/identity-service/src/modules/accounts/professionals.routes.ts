import { CountView, ErrorBody, type App, type Orm } from '@hanu/service-kit';
import { Type } from 'typebox';
import {
  ProfessionalList,
  ProfessionalQuery,
  PublicProfessional,
  SlugParams,
} from './accounts.schemas.js';
import { countProfessionals, getProfessional, listProfessionals } from './professionals.service.js';

/** Read-only directory for the public site. Approved accounts only (see `LIVE`). */
export function registerProfessionalRoutes(app: App, deps: { orm: Orm }): void {
  app.get(
    '/professionals',
    {
      config: { public: true },
      schema: {
        querystring: ProfessionalQuery,
        response: { 200: ProfessionalList, 400: ErrorBody },
      },
    },
    async (request) => await listProfessionals(deps.orm.em.fork(), request.query),
  );

  app.get(
    '/professionals/count',
    {
      config: { public: true },
      schema: {
        querystring: Type.Omit(ProfessionalQuery, ['cursor']),
        response: { 200: CountView, 400: ErrorBody },
      },
    },
    async (request) => await countProfessionals(deps.orm.em.fork(), request.query),
  );

  app.get(
    '/professionals/:slug',
    {
      config: { public: true },
      schema: { params: SlugParams, response: { 200: PublicProfessional, 404: ErrorBody } },
    },
    async (request) => await getProfessional(deps.orm.em.fork(), request.params.slug),
  );
}
