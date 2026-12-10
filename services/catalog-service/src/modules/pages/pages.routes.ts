import { ErrorBody, NotFoundError, type App, type Orm } from '@hanu/service-kit';
import { ResolveQuery, Resolution } from './pages.schemas.js';
import { resolvePage } from './pages.service.js';

/** Public: the separate front end turns a location-page path into what to render. */
export function registerPageRoutes(app: App, deps: { orm: Orm }): void {
  app.get(
    '/pages/resolve',
    {
      config: { public: true },
      schema: {
        querystring: ResolveQuery,
        response: { 200: Resolution, 400: ErrorBody, 404: ErrorBody },
      },
    },
    async (request) => {
      const page = await resolvePage(deps.orm.em.fork(), request.query.path);
      if (page === undefined) throw new NotFoundError('Page not found');
      return page;
    },
  );
}
