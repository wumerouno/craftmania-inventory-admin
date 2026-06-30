import { InventoryCategory, InventoryOfferType } from '@prisma/client';
import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { isInventoryApiAuthorized } from '@/lib/admin-auth';
import { createInventoryProduct, listInventoryProducts } from '@/lib/inventory';

const productSchema = z.object({
  sku: z.string().trim().min(2),
  name: z.string().trim().min(2),
  description: z.string().trim().optional(),
  category: z.nativeEnum(InventoryCategory).default(InventoryCategory.OTHER),
  offerType: z.nativeEnum(InventoryOfferType).default(InventoryOfferType.BUY),
  unitOfMeasure: z.string().trim().min(1).default('pcs'),
  price: z.coerce.number().nonnegative(),
  costPrice: z.preprocess(
    (value) => (value === '' || value === null ? undefined : value),
    z.coerce.number().nonnegative().optional(),
  ),
  minStockLevel: z.coerce.number().int().nonnegative().default(5),
  initialQuantity: z.coerce.number().int().nonnegative().default(0),
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  if (!(await isInventoryApiAuthorized(request))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const products = await listInventoryProducts();
  return NextResponse.json({ products });
}

export async function POST(request: NextRequest) {
  if (!(await isInventoryApiAuthorized(request))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const parsed = productSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const product = await createInventoryProduct({
      ...parsed.data,
      costPrice: parsed.data.costPrice ?? null,
    });

    return NextResponse.json({ success: true, product }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to create product.' },
      { status: 400 },
    );
  }
}
