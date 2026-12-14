import { Type } from 'typebox';

export const Params = Type.Object({ id: Type.String({ format: 'uuid' }) });
export const RaiseBody = Type.Object({
  reasonCode: Type.String({ minLength: 1, maxLength: 40 }),
  detail: Type.Optional(Type.String({ maxLength: 1000 })),
});
