import { Type } from 'typebox';

const Uuid = Type.String({ format: 'uuid' });

const billingDetails = Type.Object({
  name: Type.String({ minLength: 1, maxLength: 120 }),
  address: Type.String({ minLength: 5, maxLength: 300 }),
  stateCode: Type.String({ pattern: '^[0-9]{2}$' }),
  gstin: Type.Optional(Type.String({ pattern: '^[0-9]{2}[A-Z0-9]{13}$' })),
});

export const OrderBody = Type.Union([
  Type.Object({
    type: Type.Literal('subscription'),
    planPriceId: Uuid,
    billingDetails,
    autoRenew: Type.Optional(
      Type.Object({
        method: Type.Union([Type.Literal('card'), Type.Literal('upi')]),
        email: Type.String({ format: 'email', maxLength: 200 }),
        phone: Type.String({ pattern: '^\\+?[0-9]{10,15}$' }),
      }),
    ),
  }),
  Type.Object({ type: Type.Literal('point_pack'), packId: Uuid, billingDetails }),
  Type.Object({ type: Type.Literal('requirement_fee'), requirementId: Uuid, billingDetails }),
]);
export const OrderHeaders = Type.Object({
  'idempotency-key': Type.String({ pattern: '^[A-Za-z0-9_-]{8,100}$' }),
});
export const Checkout = Type.Object({
  orderId: Type.String(),
  gatewayOrderId: Type.String(),
  keyId: Type.String(),
  amount: Type.String(),
  currency: Type.String(),
  /** Set when checkout must also authorise a mandate. */
  customerId: Type.Optional(Type.String()),
});
export const IdParams = Type.Object({ id: Uuid });
export const VerifyBody = Type.Object({
  razorpayPaymentId: Type.String({ pattern: '^[A-Za-z0-9_]{1,60}$' }),
  razorpaySignature: Type.String({ pattern: '^[a-f0-9]{64}$' }),
});
export const OrderStatus = Type.Object({ status: Type.String() });
export const WebhookHeaders = Type.Object({
  'x-razorpay-signature': Type.String({ maxLength: 128 }),
  'x-razorpay-event-id': Type.String({ minLength: 1, maxLength: 100 }),
});
export const Received = Type.Object({ result: Type.String() });

export const ListQuery = Type.Object({ cursor: Type.Optional(Type.String({ maxLength: 200 })) });
export const StaffOrders = Type.Object({
  data: Type.Array(
    Type.Object({
      id: Type.String(),
      createdAt: Type.String(),
      status: Type.String(),
      item: Type.String(),
      buyerName: Type.String(),
      total: Type.String(),
      currency: Type.String(),
      accountId: Type.Union([Type.String(), Type.Null()]),
    }),
  ),
  nextCursor: Type.Union([Type.String(), Type.Null()]),
});
