import { api } from '@hanu/web-kit';

export interface Checkout {
  orderId: string;
  gatewayOrderId: string;
  keyId: string;
  amount: string;
  currency: string;
  customerId?: string;
}

interface PaymentProof {
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayOptions {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  customer_id?: string;
  recurring?: boolean;
  handler: (proof: PaymentProof) => void;
  modal: { ondismiss: () => void };
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => { open: () => void };
  }
}

const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';

async function loadRazorpay(): Promise<NonNullable<Window['Razorpay']>> {
  if (window.Razorpay === undefined) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = SCRIPT;
      script.onload = () => {
        resolve();
      };
      script.onerror = () => {
        script.remove();
        reject(new Error('The payment window could not be loaded'));
      };
      document.head.append(script);
    });
  }
  if (window.Razorpay === undefined) throw new Error('The payment window could not be loaded');
  return window.Razorpay;
}

/** Opens Razorpay for an order. True once our server has confirmed the payment; false if closed. */
export async function pay(checkout: Checkout): Promise<boolean> {
  const Razorpay = await loadRazorpay();
  const proof = await new Promise<PaymentProof | null>((resolve) => {
    new Razorpay({
      key: checkout.keyId,
      order_id: checkout.gatewayOrderId,
      amount: Number(checkout.amount),
      currency: checkout.currency,
      ...(checkout.customerId === undefined
        ? {}
        : { customer_id: checkout.customerId, recurring: true }),
      handler: resolve,
      modal: {
        ondismiss: () => {
          resolve(null);
        },
      },
    }).open();
  });
  if (proof === null) return false;
  await api(`/billing/orders/${checkout.orderId}/verify`, {
    method: 'POST',
    body: {
      razorpayPaymentId: proof.razorpay_payment_id,
      razorpaySignature: proof.razorpay_signature,
    },
  });
  return true;
}
