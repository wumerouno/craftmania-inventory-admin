import { NextResponse } from 'next/server';

import { getInventoryProductImage } from '@/lib/inventory';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(
  _request: Request,
  context: { params: Promise<{ productId: string }> },
) {
  const { productId } = await context.params;
  const image = await getInventoryProductImage(productId);

  if (!image?.imageData || !image.imageMimeType) {
    return NextResponse.json({ error: 'Image not found.' }, { status: 404 });
  }

  return new Response(image.imageData, {
    headers: {
      'Content-Type': image.imageMimeType,
      'Content-Length': String(image.imageSizeBytes || image.imageData.byteLength),
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
