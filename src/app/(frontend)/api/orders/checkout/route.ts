import { NextResponse } from 'next/server';
import { z } from 'zod';

import { createInventoryOrder } from '@/lib/orders';

const checkoutSchema = z.object({
  customerName: z.string().trim().min(2),
  customerEmail: z.string().trim().email(),
  phone: z.string().trim().min(5),
  address: z.string().trim().min(3),
  city: z.string().trim().min(2),
  paymentMethod: z.string().trim().min(2),
  items: z.array(
    z.object({
      productId: z.string().uuid(),
      quantity: z.coerce.number().int().positive(),
      selectedVariations: z.unknown().optional(),
    }),
  ).min(1),
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const parsed = checkoutSchema.safeParse(await req.json());

    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    const order = await createInventoryOrder(parsed.data);

    return NextResponse.json({
      success: true,
      orderId: order.id,
      orderNumber: order.orderNumber,
      totalAmount: Number(order.totalAmount),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to create order.' },
      { status: 400 },
    );
  }
}
