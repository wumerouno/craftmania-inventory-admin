import { NextResponse } from 'next/server';
import { z } from 'zod';

import { markInventoryOrderPaid } from '@/lib/orders';
import { verifyPaystackOrderPayment } from '@/lib/paystack';

const verifySchema = z.object({
  orderId: z.string().uuid(),
  paystackReference: z.string().trim().min(1, 'Paystack reference is required.'),
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const parsed = verifySchema.safeParse(await req.json());

    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    await verifyPaystackOrderPayment({
      orderId: parsed.data.orderId,
      reference: parsed.data.paystackReference,
    });

    const result = await markInventoryOrderPaid({
      orderId: parsed.data.orderId,
      paystackReference: parsed.data.paystackReference,
      createdBy: 'checkout',
    });

    return NextResponse.json({ success: true, order: result.order });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to verify order.' },
      { status: 400 },
    );
  }
}
