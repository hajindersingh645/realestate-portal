import { Type } from 'typebox';
import type { STAGES } from './pipeline.service.js';

const Str = Type.String();
const Nullable = Type.Union([Type.String(), Type.Null()]);

export const Params = Type.Object({ id: Type.String({ format: 'uuid' }) });
export const StageBody = Type.Object({
  stage: Type.Unsafe<Exclude<(typeof STAGES)[number], 'new'>>({
    type: 'string',
    enum: ['contacted', 'interested', 'site_visit', 'negotiation', 'closed', 'lost'],
  }),
  lostReasonCode: Type.Optional(Type.String({ maxLength: 40 })),
  note: Type.Optional(Type.String({ maxLength: 500 })),
});
export const NoteBody = Type.Object({
  body: Type.String({ minLength: 1, maxLength: 2000, pattern: '\\S' }),
});

const Events = Type.Array(
  Type.Object({
    stage: Str,
    lostReasonCode: Nullable,
    note: Nullable,
    userId: Str,
    createdAt: Str,
  }),
);
export const Timeline = Type.Object({
  unlockId: Str,
  stage: Str,
  events: Events,
  notes: Type.Array(Type.Object({ id: Str, userId: Str, body: Str, createdAt: Str })),
  dispute: Type.Union([
    Type.Object({
      status: Str,
      reasonCode: Str,
      detail: Nullable,
      decisionNote: Nullable,
      createdAt: Str,
    }),
    Type.Null(),
  ]),
});
export const StaffLeads = Type.Object({
  data: Type.Array(
    Type.Object({
      unlockId: Str,
      accountId: Str,
      accountName: Nullable,
      unlockedAt: Str,
      stage: Str,
      events: Events,
    }),
  ),
});
