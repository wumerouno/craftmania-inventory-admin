import sharp from 'sharp';

export const PRODUCT_IMAGE_MAX_SOURCE_BYTES = 5 * 1024 * 1024;
export const PRODUCT_IMAGE_MAX_STORED_BYTES = 300 * 1024;

const allowedImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const outputQualities = [78, 70, 62, 54, 46];

export type OptimizedProductImage = {
  data: Uint8Array<ArrayBuffer>;
  mimeType: 'image/webp';
  sizeBytes: number;
};

export async function optimizeProductImageFile(value: FormDataEntryValue | null) {
  if (!isUploadFile(value) || value.size === 0) {
    return null;
  }

  if (!allowedImageTypes.has(value.type)) {
    throw new Error('Product image must be a JPEG, PNG, or WebP file.');
  }

  if (value.size > PRODUCT_IMAGE_MAX_SOURCE_BYTES) {
    throw new Error(`Product image must be ${formatFileSize(PRODUCT_IMAGE_MAX_SOURCE_BYTES)} or smaller before upload.`);
  }

  const input = Buffer.from(await value.arrayBuffer());
  const baseImage = sharp(input, { limitInputPixels: 18_000_000 })
    .rotate()
    .resize({
      width: 1200,
      height: 1200,
      fit: 'inside',
      withoutEnlargement: true,
    });

  for (const quality of outputQualities) {
    const data = await baseImage.clone().webp({ quality, effort: 4 }).toBuffer();

    if (data.byteLength <= PRODUCT_IMAGE_MAX_STORED_BYTES) {
      return {
        data: toPlainUint8Array(data),
        mimeType: 'image/webp',
        sizeBytes: data.byteLength,
      } satisfies OptimizedProductImage;
    }
  }

  throw new Error(`Product image could not be compressed below ${formatFileSize(PRODUCT_IMAGE_MAX_STORED_BYTES)}.`);
}

export function formatFileSize(bytes: number) {
  if (bytes >= 1024 * 1024) {
    return `${Math.round((bytes / 1024 / 1024) * 10) / 10}MB`;
  }

  return `${Math.round(bytes / 1024)}KB`;
}

function isUploadFile(value: FormDataEntryValue | null): value is File {
  return typeof File !== 'undefined' && value instanceof File;
}

function toPlainUint8Array(buffer: Buffer): Uint8Array<ArrayBuffer> {
  const arrayBuffer = new ArrayBuffer(buffer.byteLength);
  const view = new Uint8Array(arrayBuffer);
  view.set(buffer);
  return view;
}
