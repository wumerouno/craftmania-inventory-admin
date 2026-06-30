import crypto from 'crypto';
import { NextResponse } from 'next/server';

import { markInventoryOrderPaid } from '@/lib/orders';
import { verifyPaystackOrderPayment } from '@/lib/paystack';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get('x-paystack-signature');
    const secret = process.env.PAYSTACK_SECRET_KEY;

    if (!signature) {
      return NextResponse.json({ message: 'Missing signature' }, { status: 400 });
    }

    if (!secret) {
      console.error('PAYSTACK_SECRET_KEY is not defined');
      return NextResponse.json({ message: 'Server configuration error' }, { status: 500 });
    }

    const hash = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');

    if (hash !== signature) {
      return NextResponse.json({ message: 'Invalid signature' }, { status: 400 });
    }

    const event = JSON.parse(rawBody);

    if (event.event === 'charge.success') {
      const orderId = event.data?.metadata?.orderId;
      const reference = event.data?.reference;

      if (!orderId || !reference) {
        return NextResponse.json({ message: 'Missing orderId or reference in Paystack event' }, { status: 400 });
      }

      await verifyPaystackOrderPayment({
        orderId,
        reference,
      });

      await markInventoryOrderPaid({
        orderId,
        paystackReference: reference,
        createdBy: 'paystack-webhook',
      });
    }

    return NextResponse.json({ message: 'Webhook received' }, { status: 200 });
  } catch (error) {
    console.error('Webhook processing error:', error);
    return NextResponse.json({ message: 'Internal Server Error' }, { status: 500 });
  }
}
