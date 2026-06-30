import { InventoryMovementType } from '@prisma/client';
import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { isInventoryApiAuthorized } from '@/lib/admin-auth';
import { adjustInventoryStock } from '@/lib/inventory';

const adjustmentSchema = z.object({
  productId: z.string().uuid(),
  locationId: z.string().uuid().optional(),
  adjustment: z.coerce.number().int(),
  movementType: z.nativeEnum(InventoryMovementType),
  reason: z.string().trim().min(3),
  notes: z.string().trim().optional(),
  sourceType: z.string().trim().optional(),
  sourceRecord: z.string().trim().optional(),
  idempotencyKey: z.string().trim().optional(),
  createdBy: z.string().trim().optional(),
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  if (!(await isInventoryApiAuthorized(request))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const parsed = adjustmentSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const result = await adjustInventoryStock(parsed.data);
    return NextResponse.json({ success: true, result });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Transaction failed.' },
      { status: 400 },
    );
  }
}
