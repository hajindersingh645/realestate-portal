import { actorOf, ErrorBody, ValidationError, type App, type Orm } from '@hanu/service-kit';
import { Value } from 'typebox/value';
import * as s from './settings.schemas.js';
import { listSettings, saveSetting } from './settings.service.js';

const PERMISSION = 'admin.billing.manage';
const errors = { 400: ErrorBody, 401: ErrorBody, 403: ErrorBody, 409: ErrorBody };

export function registerSettingRoutes(app: App, deps: { orm: Orm; serviceName: string }): void {
  app.get(
    '/admin/settings',
    { config: { permission: PERMISSION }, schema: { response: { 200: s.SettingList, ...errors } } },
    async () => ({ data: await listSettings(deps.orm.em.fork()) }),
  );
  app.put(
    '/admin/settings/:key',
    {
      config: { permission: PERMISSION },
      schema: {
        params: s.SettingParams,
        body: s.SettingBody,
        response: { 200: s.SettingView, ...errors },
      },
    },
    async (request) => {
      const { key } = request.params;
      const schema = s.SETTING_VALUES.get(key);
      if (schema === undefined || !Value.Check(schema, request.body.value)) {
        throw new ValidationError(`body/value is not a valid value for ${key}`);
      }
      return await saveSetting(
        deps.orm.em.fork(),
        actorOf(request, deps.serviceName),
        key,
        request.body.value,
      );
    },
  );
}
