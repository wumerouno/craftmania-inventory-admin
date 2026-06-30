import { type NextRequest, NextResponse } from 'next/server';

import { isInventoryApiAuthorized } from '@/lib/admin-auth';
import { getAvailable, listInventoryProducts } from '@/lib/inventory';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  if (!(await isInventoryApiAuthorized(request))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const products = await listInventoryProducts();
  const rows = [
    [
      'sku',
      'name',
      'description',
      'category',
      'offerType',
      'active',
      'available',
      'minStockLevel',
      'unitOfMeasure',
      'price',
      'costPrice',
      'imageUrl',
    ],
    ...products.map((product) => [
      product.sku,
      product.name,
      product.description || '',
      product.category,
      product.offerType,
      product.active ? 'true' : 'false',
      String(getAvailable(product)),
      String(product.minStockLevel),
      product.unitOfMeasure,
      String(product.price),
      product.costPrice ? String(product.costPrice) : '',
      product.imageUrl || '',
    ]),
  ];

  const csv = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="craftmania-inventory-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}

function escapeCsvCell(value: string) {
  if (/[",\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }

  return value;
}
