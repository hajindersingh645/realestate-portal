import { Type } from 'typebox';
import { Amount } from '../catalogue/index.js';

const Nullable = Type.Union([Type.String(), Type.Null()]);
export const Params = Type.Object({ id: Type.String({ format: 'uuid' }) });
export const RefundBody = Type.Object({
  amount: Amount,
  reason: Type.String({ minLength: 3, maxLength: 300, pattern: '\\S' }),
});
export const Refunds = Type.Object({
  data: Type.Array(
    Type.Object({
      id: Type.String(),
      amount: Type.String(),
      reason: Type.String(),
      status: Type.String(),
      createdAt: Type.String(),
      processedAt: Nullable,
    }),
  ),
});
