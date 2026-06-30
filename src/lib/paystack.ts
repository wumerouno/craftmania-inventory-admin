import { db } from '@/lib/db';

type PaystackVerifyResponse = {
  status?: boolean;
  message?: string;
  data?: {
    status?: string;
    amount?: number;
    reference?: string;
    metadata?: unknown;
  };
};

type VerifyPaystackOrderPaymentInput = {
  orderId: string;
  reference?: string;
};

export async function verifyPaystackOrderPayment(input: VerifyPaystackOrderPaymentInput) {
  const reference = input.reference?.trim();

  if (!reference) {
    throw new Error('Paystack reference is required.');
  }

  const order = await db.inventoryOrder.findUnique({
    where: { id: input.orderId },
    select: {
      id: true,
      totalAmount: true,
    },
  });

  if (!order) {
    throw new Error('Order not found.');
  }

  if (reference.startsWith('SIM-')) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Simulated payment references are not allowed in production.');
    }

    return;
  }

  const secret = process.env.PAYSTACK_SECRET_KEY;

  if (!secret) {
    throw new Error('PAYSTACK_SECRET_KEY is required to confirm Paystack payments.');
  }

  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${secret}`,
      },
      cache: 'no-store',
    },
  );
  const verification = (await response.json().catch(() => null)) as PaystackVerifyResponse | null;

  if (!response.ok || !verification?.status) {
    throw new Error(verification?.message || 'Paystack payment verification failed.');
  }

  if (verification.data?.status !== 'success') {
    throw new Error(`Paystack payment is ${verification.data?.status || 'not successful'}.`);
  }

  const expectedAmount = Math.round(Number(order.totalAmount) * 100);

  if (verification.data.amount !== expectedAmount) {
    throw new Error('Paystack payment amount does not match the order total.');
  }

  const metadata = getMetadataObject(verification.data.metadata);
  const metadataOrderId = metadata.orderId;

  if (metadataOrderId !== order.id) {
    throw new Error('Paystack transaction does not match this order.');
  }
}

function getMetadataObject(metadata: unknown): Record<string, unknown> {
  if (metadata && typeof metadata === 'object' && !Array.isArray(metadata)) {
    return metadata as Record<string, unknown>;
  }

  if (typeof metadata === 'string' && metadata.trim()) {
    try {
      const parsed = JSON.parse(metadata);

      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }

  return {};
}
