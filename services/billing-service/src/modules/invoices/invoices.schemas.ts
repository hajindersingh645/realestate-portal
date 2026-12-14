import { Type } from 'typebox';

export const IdParams = Type.Object({ id: Type.String({ format: 'uuid' }) });
export const ListQuery = Type.Object({ cursor: Type.Optional(Type.String({ maxLength: 200 })) });
export const InvoiceList = Type.Object({
  data: Type.Array(
    Type.Object({
      id: Type.String(),
      number: Type.String(),
      kind: Type.String(),
      issuedAt: Type.String(),
      currency: Type.String(),
      total: Type.String(),
      purpose: Type.String(),
      ready: Type.Boolean(),
    }),
  ),
  nextCursor: Type.Union([Type.String(), Type.Null()]),
});
