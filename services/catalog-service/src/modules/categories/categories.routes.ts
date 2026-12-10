import { actorOf, ErrorBody, type App, type Orm } from '@hanu/service-kit';
import {
  CategoryList,
  CategoryParams,
  CategoryView,
  CreateCategoryBody,
  UpdateCategoryBody,
} from './categories.schemas.js';
import { createCategory, listCategories, updateCategory } from './categories.service.js';

const PERMISSION = 'admin.seo.manage';
const ERRORS = { 400: ErrorBody, 401: ErrorBody, 403: ErrorBody };

export function registerCategoryRoutes(app: App, deps: { orm: Orm; serviceName: string }): void {
  const em = () => deps.orm.em.fork();

  /** Public: active categories, for the front end's menus. */
  app.get(
    '/categories',
    { config: { public: true }, schema: { response: { 200: CategoryList } } },
    async () => ({ data: await listCategories(em(), { activeOnly: true }) }),
  );

  app.get(
    '/admin/categories',
    {
      config: { permission: PERMISSION },
      schema: { response: { 200: CategoryList, 401: ErrorBody, 403: ErrorBody } },
    },
    async () => ({ data: await listCategories(em(), { activeOnly: false }) }),
  );

  app.post(
    '/admin/categories',
    {
      config: { permission: PERMISSION },
      schema: {
        body: CreateCategoryBody,
        response: { 201: CategoryView, ...ERRORS, 409: ErrorBody },
      },
    },
    async (request, reply) =>
      reply
        .status(201)
        .send(await createCategory(em(), request.body, actorOf(request, deps.serviceName))),
  );

  app.patch(
    '/admin/categories/:id',
    {
      config: { permission: PERMISSION },
      schema: {
        params: CategoryParams,
        body: UpdateCategoryBody,
        response: { 200: CategoryView, ...ERRORS, 404: ErrorBody, 409: ErrorBody },
      },
    },
    async (request) =>
      await updateCategory(
        em(),
        request.params.id,
        request.body,
        actorOf(request, deps.serviceName),
      ),
  );
}
