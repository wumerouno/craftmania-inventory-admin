import { NextResponse } from 'next/server';

import { getAvailable, listInventoryProducts } from '@/lib/inventory';
import { sendAdminWhatsAppText } from '@/lib/whatsapp';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const authHeader = request.headers.get('authorization');

  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const products = await listInventoryProducts();
  const lowStockItems = products
    .filter((product) => product.active)
    .map((product) => ({
      sku: product.sku,
      product: product.name,
      available: getAvailable(product),
      reorderLevel: product.minStockLevel,
    }))
    .filter((item) => item.available <= item.reorderLevel);

  if (lowStockItems.length > 0) {
    const message = [
      'Craftmania Hub: Low stock alert',
      ...lowStockItems.map(
        (item) => `- ${item.product} (${item.sku}): ${item.available} left, reorder at ${item.reorderLevel}`,
      ),
    ].join('\n');

    const result = await sendAdminWhatsAppText(message);

    if (!result.sent && !result.skipped) {
      console.error('Low stock WhatsApp alert failed:', result.reason);
    }
  }

  return NextResponse.json({
    success: true,
    count: lowStockItems.length,
    items: lowStockItems,
  });
}
