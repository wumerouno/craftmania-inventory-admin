import { NextResponse } from 'next/server';

import { releaseExpiredPaystackReservations } from '@/lib/orders';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  return releaseExpiredReservations(request);
}

export async function POST(request: Request) {
  return releaseExpiredReservations(request);
}

async function releaseExpiredReservations(request: Request) {
  const authHeader = request.headers.get('authorization');

  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const result = await releaseExpiredPaystackReservations();

  return NextResponse.json({
    success: true,
    ...result,
  });
}
