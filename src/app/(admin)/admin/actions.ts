'use server';

import { AdminRole, InventoryCategory, InventoryMovementType, InventoryOfferType } from '@prisma/client';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import * as XLSX from 'xlsx';
import { z } from 'zod';

import {
  clearAdminSession,
  createAdminSession,
  createAdminUser,
  createFirstAdminUser,
  requireAdmin,
  resetAdminUserPassword,
  setAdminUserActive,
  updateAdminUserRole,
} from '@/lib/admin-auth';
import {
  adjustInventoryStock,
  attachInventoryProductImage,
  createInventoryProduct,
  importInventoryProducts,
  setInventoryProductActive,
  updateInventoryProduct,
  type ProductImportInput,
} from '@/lib/inventory';
import { createInventoryOrder, markInventoryOrderPaid } from '@/lib/orders';
import { optimizeProductImageFile } from '@/lib/product-media';

const INVENTORY_IMPORT_MAX_FILE_BYTES = 2 * 1024 * 1024;

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

const setupAdminSchema = z.object({
  name: z.string().trim().min(2, 'Name is required.'),
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(10, 'Password must be at least 10 characters.'),
  setupToken: z.string().min(1, 'Setup token is required.'),
});

const adminUserSchema = z.object({
  name: z.string().trim().min(2, 'Name is required.'),
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(10, 'Password must be at least 10 characters.'),
  role: z.nativeEnum(AdminRole),
});

const adminRoleSchema = z.object({
  role: z.nativeEnum(AdminRole),
});

const adminPasswordSchema = z.object({
  password: z.string().min(10, 'Password must be at least 10 characters.'),
});

const imageUrlSchema = z
  .string()
  .trim()
  .refine((value) => value.startsWith('/') || URL.canParse(value), 'Image URL must be a URL or public path.');

const productSchema = z.object({
  sku: z.string().trim().min(2, 'SKU is required.'),
  name: z.string().trim().min(2, 'Name is required.'),
  description: z.string().trim().optional(),
  category: z.nativeEnum(InventoryCategory),
  offerType: z.nativeEnum(InventoryOfferType),
  unitOfMeasure: z.string().trim().min(1).default('pcs'),
  price: z.coerce.number().nonnegative(),
  costPrice: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.coerce.number().nonnegative().optional(),
  ),
  imageUrl: z.preprocess(
    (value) => (value === '' ? undefined : value),
    imageUrlSchema.optional(),
  ),
  minStockLevel: z.coerce.number().int().nonnegative(),
  initialQuantity: z.coerce.number().int().nonnegative().optional(),
});

const stockAdjustmentSchema = z.object({
  productId: z.string().uuid(),
  locationId: z.string().uuid().optional().or(z.literal('')),
  adjustment: z.coerce.number().int(),
  movementType: z.nativeEnum(InventoryMovementType),
  reason: z.string().trim().min(3, 'Reason is required.'),
  notes: z.string().trim().optional(),
});

const inStoreOrderSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.coerce.number().int().positive('Quantity must be greater than zero.'),
  customerName: z.string().trim().optional(),
  phone: z.string().trim().optional(),
});

export async function loginAdmin(formData: FormData) {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    redirect(`/admin/login?error=${encodeURIComponent(parsed.error.issues[0]?.message || 'Invalid login.')}`);
  }

  try {
    await createAdminSession(parsed.data.email, parsed.data.password);
  } catch (error) {
    redirect(`/admin/login?error=${encodeURIComponent(getErrorMessage(error))}`);
  }

  redirect('/admin');
}

export async function setupFirstAdminAction(formData: FormData) {
  const parsed = setupAdminSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    redirect(`/admin/setup?error=${encodeURIComponent(parsed.error.issues[0]?.message || 'Invalid setup details.')}`);
  }

  try {
    await createFirstAdminUser(parsed.data);
    await createAdminSession(parsed.data.email, parsed.data.password);
  } catch (error) {
    redirect(`/admin/setup?error=${encodeURIComponent(getErrorMessage(error))}`);
  }

  redirect('/admin?notice=Owner account created');
}

export async function logoutAdmin() {
  await clearAdminSession();
  redirect('/admin/login');
}

export async function createProductAction(formData: FormData) {
  await requireAdmin(AdminRole.MANAGER);

  const parsed = productSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    redirect(`/admin?error=${encodeURIComponent(parsed.error.issues[0]?.message || 'Invalid product.')}`);
  }

  try {
    const image = await optimizeProductImageFile(formData.get('imageFile'));
    const product = await createInventoryProduct({
      ...parsed.data,
      costPrice: parsed.data.costPrice ?? null,
    });

    if (image) {
      await attachInventoryProductImage(product.id, image);
    }
  } catch (error) {
    redirect(`/admin?error=${encodeURIComponent(getErrorMessage(error))}`);
  }

  revalidatePath('/admin');
  redirect('/admin?notice=Product created');
}

export async function adjustStockAction(formData: FormData) {
  await requireAdmin(AdminRole.MANAGER);

  const parsed = stockAdjustmentSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    redirect(`/admin?error=${encodeURIComponent(parsed.error.issues[0]?.message || 'Invalid adjustment.')}`);
  }

  try {
    await adjustInventoryStock({
      ...parsed.data,
      locationId: parsed.data.locationId || undefined,
      createdBy: 'admin',
    });
  } catch (error) {
    redirect(`/admin?error=${encodeURIComponent(getErrorMessage(error))}`);
  }

  revalidatePath('/admin');
  redirect('/admin?notice=Stock adjusted');
}

export async function importInventoryProductsAction(formData: FormData) {
  await requireAdmin(AdminRole.MANAGER);

  let notice = '';

  try {
    const rows = await parseInventoryImportFile(formData.get('inventoryFile'));
    const result = await importInventoryProducts(rows);

    notice = `Imported ${result.total} products: ${result.created} created, ${result.updated} updated, ${result.stockAdjusted} stock counts adjusted`;
  } catch (error) {
    redirect(`/admin?error=${encodeURIComponent(getErrorMessage(error))}`);
  }

  revalidatePath('/admin');
  redirect(`/admin?notice=${encodeURIComponent(notice)}`);
}

export async function recordInStoreOrderAction(formData: FormData) {
  await requireAdmin(AdminRole.STAFF);

  const parsed = inStoreOrderSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    redirect(`/admin?error=${encodeURIComponent(parsed.error.issues[0]?.message || 'Invalid sale.')}`);
  }

  const customerName = parsed.data.customerName || 'Walk-in customer';
  const phone = parsed.data.phone || 'In-store';
  let orderNumber = '';

  try {
    const order = await createInventoryOrder({
      customerName,
      customerEmail: 'instore@craftmania.local',
      phone,
      address: 'In-store',
      city: 'In-store',
      paymentMethod: 'in_store',
      notifyAdmin: false,
      items: [
        {
          productId: parsed.data.productId,
          quantity: parsed.data.quantity,
        },
      ],
    });

    await markInventoryOrderPaid({
      orderId: order.id,
      paystackReference: `INSTORE-${order.orderNumber}`,
      createdBy: 'admin-instore',
    });

    orderNumber = order.orderNumber;
  } catch (error) {
    redirect(`/admin?error=${encodeURIComponent(getErrorMessage(error))}`);
  }

  revalidatePath('/admin');
  redirect(`/admin?notice=${encodeURIComponent(`In-store order ${orderNumber} recorded`)}`);
}

export async function markOrderPaidAction(orderId: string) {
  await requireAdmin(AdminRole.STAFF);

  let notice = 'Order marked paid';

  try {
    const result = await markInventoryOrderPaid({
      orderId,
      createdBy: 'admin',
    });

    notice = result.alreadyPaid
      ? `Order ${result.order.orderNumber} was already paid`
      : `Order ${result.order.orderNumber} marked paid`;
  } catch (error) {
    redirect(`/admin?error=${encodeURIComponent(getErrorMessage(error))}`);
  }

  revalidatePath('/admin');
  redirect(`/admin?notice=${encodeURIComponent(notice)}`);
}

export async function updateProductAction(productId: string, formData: FormData) {
  await requireAdmin(AdminRole.MANAGER);

  const parsed = productSchema.omit({ initialQuantity: true }).safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    redirect(
      `/admin/products/${productId}?error=${encodeURIComponent(
        parsed.error.issues[0]?.message || 'Invalid product.',
      )}`,
    );
  }

  try {
    const image = await optimizeProductImageFile(formData.get('imageFile'));

    await updateInventoryProduct(productId, {
      ...parsed.data,
      costPrice: parsed.data.costPrice ?? null,
      imageUrl: parsed.data.imageUrl ?? null,
    });

    if (image) {
      await attachInventoryProductImage(productId, image);
    }
  } catch (error) {
    redirect(`/admin/products/${productId}?error=${encodeURIComponent(getErrorMessage(error))}`);
  }

  revalidatePath('/admin');
  revalidatePath(`/admin/products/${productId}`);
  redirect(`/admin/products/${productId}?notice=Product updated`);
}

export async function setProductActiveAction(productId: string, active: boolean) {
  await requireAdmin(AdminRole.MANAGER);

  try {
    await setInventoryProductActive(productId, active);
  } catch (error) {
    redirect(`/admin?error=${encodeURIComponent(getErrorMessage(error))}`);
  }

  revalidatePath('/admin');
  revalidatePath(`/admin/products/${productId}`);
  redirect(`/admin?notice=${encodeURIComponent(active ? 'Product reactivated' : 'Product deactivated')}`);
}

export async function createAdminUserAction(formData: FormData) {
  const parsed = adminUserSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    redirect(`/admin/users?error=${encodeURIComponent(parsed.error.issues[0]?.message || 'Invalid admin user.')}`);
  }

  try {
    await createAdminUser(parsed.data);
  } catch (error) {
    redirect(`/admin/users?error=${encodeURIComponent(getErrorMessage(error))}`);
  }

  revalidatePath('/admin/users');
  redirect('/admin/users?notice=Admin user created');
}

export async function updateAdminUserRoleAction(adminUserId: string, formData: FormData) {
  const parsed = adminRoleSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    redirect(`/admin/users?error=${encodeURIComponent(parsed.error.issues[0]?.message || 'Invalid role.')}`);
  }

  try {
    await updateAdminUserRole(adminUserId, parsed.data.role);
  } catch (error) {
    redirect(`/admin/users?error=${encodeURIComponent(getErrorMessage(error))}`);
  }

  revalidatePath('/admin/users');
  redirect('/admin/users?notice=Admin role updated');
}

export async function setAdminUserActiveAction(adminUserId: string, active: boolean) {
  try {
    await setAdminUserActive(adminUserId, active);
  } catch (error) {
    redirect(`/admin/users?error=${encodeURIComponent(getErrorMessage(error))}`);
  }

  revalidatePath('/admin/users');
  redirect(`/admin/users?notice=${encodeURIComponent(active ? 'Admin user reactivated' : 'Admin user deactivated')}`);
}

export async function resetAdminUserPasswordAction(adminUserId: string, formData: FormData) {
  const parsed = adminPasswordSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    redirect(`/admin/users?error=${encodeURIComponent(parsed.error.issues[0]?.message || 'Invalid password.')}`);
  }

  try {
    await resetAdminUserPassword(adminUserId, parsed.data.password);
  } catch (error) {
    redirect(`/admin/users?error=${encodeURIComponent(getErrorMessage(error))}`);
  }

  revalidatePath('/admin/users');
  redirect('/admin/users?notice=Admin password reset');
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Request failed.';
}

async function parseInventoryImportFile(value: FormDataEntryValue | null): Promise<ProductImportInput[]> {
  if (!isUploadFile(value) || value.size === 0) {
    throw new Error('Choose a CSV or Excel inventory file to import.');
  }

  if (value.size > INVENTORY_IMPORT_MAX_FILE_BYTES) {
    throw new Error('Inventory import file must be 2MB or smaller.');
  }

  const extension = getFileExtension(value.name);

  if (!['csv', 'xlsx', 'xls'].includes(extension)) {
    throw new Error('Inventory import file must be .csv, .xlsx, or .xls.');
  }

  const workbook = XLSX.read(Buffer.from(await value.arrayBuffer()), { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];

  if (!sheetName) {
    throw new Error('Inventory import file does not contain a worksheet.');
  }

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], {
    defval: '',
  });
  const parsedRows = rows
    .map((row, index) => parseInventoryImportRow(row, index + 2))
    .filter((row): row is ProductImportInput => row !== null);

  if (parsedRows.length === 0) {
    throw new Error('Inventory import file has no product rows.');
  }

  const seenSkus = new Set<string>();

  for (const row of parsedRows) {
    const key = row.sku.toLowerCase();

    if (seenSkus.has(key)) {
      throw new Error(`Duplicate SKU in import file: ${row.sku}`);
    }

    seenSkus.add(key);
  }

  return parsedRows;
}

function parseInventoryImportRow(row: Record<string, unknown>, rowNumber: number): ProductImportInput | null {
  if (isEmptyImportRow(row)) {
    return null;
  }

  const sku = readRequiredText(row, ['sku', 'productCode', 'code'], rowNumber, 'sku');
  const name = readRequiredText(row, ['name', 'productName', 'title'], rowNumber, 'name');
  const price = readRequiredNumber(row, ['price', 'sellingPrice', 'amount'], rowNumber, 'price');
  const costPrice = readOptionalNumber(row, ['costPrice', 'cost', 'purchasePrice'], rowNumber, 'costPrice');
  const minStockLevel = readOptionalNumber(row, ['minStockLevel', 'reorder', 'reorderLevel'], rowNumber, 'minStockLevel');
  const initialQuantity = readOptionalNumber(
    row,
    ['available', 'quantity', 'stock', 'initialQuantity', 'openingStock'],
    rowNumber,
    'quantity',
  );

  if (initialQuantity !== undefined && !Number.isInteger(initialQuantity)) {
    throw new Error(`Row ${rowNumber}: quantity must be a whole number.`);
  }

  if (minStockLevel !== undefined && !Number.isInteger(minStockLevel)) {
    throw new Error(`Row ${rowNumber}: minStockLevel must be a whole number.`);
  }

  return {
    sku,
    name,
    description: readOptionalText(row, ['description', 'details']),
    category: parseCategory(readOptionalText(row, ['category']), rowNumber),
    offerType: parseOfferType(readOptionalText(row, ['offerType', 'type', 'productType']), rowNumber),
    unitOfMeasure: readOptionalText(row, ['unitOfMeasure', 'unit']) || 'pcs',
    price,
    costPrice: costPrice ?? null,
    imageUrl: readOptionalText(row, ['imageUrl', 'image', 'photoUrl']) || null,
    minStockLevel: minStockLevel ?? 5,
    initialQuantity: initialQuantity === undefined ? undefined : initialQuantity,
    active: parseOptionalBoolean(readOptionalText(row, ['active', 'enabled', 'status'])),
  };
}

function parseCategory(value: string | undefined, rowNumber: number) {
  if (!value) {
    return InventoryCategory.OTHER;
  }

  const category = {
    millinery: InventoryCategory.MILLINERY,
    beadedjewellery: InventoryCategory.BEADED_JEWELLERY,
    beads: InventoryCategory.BEADED_JEWELLERY,
    jewellery: InventoryCategory.BEADED_JEWELLERY,
    costumes: InventoryCategory.COSTUMES,
    costume: InventoryCategory.COSTUMES,
    bridal: InventoryCategory.BRIDAL,
    rawmaterial: InventoryCategory.RAW_MATERIAL,
    material: InventoryCategory.RAW_MATERIAL,
    other: InventoryCategory.OTHER,
  }[normalizeImportKey(value)];

  if (!category) {
    throw new Error(`Row ${rowNumber}: unknown category "${value}".`);
  }

  return category;
}

function parseOfferType(value: string | undefined, rowNumber: number) {
  if (!value) {
    return InventoryOfferType.BUY;
  }

  const offerType = {
    buy: InventoryOfferType.BUY,
    sale: InventoryOfferType.BUY,
    sell: InventoryOfferType.BUY,
    hire: InventoryOfferType.HIRE,
    rental: InventoryOfferType.HIRE,
    rent: InventoryOfferType.HIRE,
    commission: InventoryOfferType.COMMISSION,
    custom: InventoryOfferType.COMMISSION,
    material: InventoryOfferType.MATERIAL,
    rawmaterial: InventoryOfferType.MATERIAL,
  }[normalizeImportKey(value)];

  if (!offerType) {
    throw new Error(`Row ${rowNumber}: unknown offerType "${value}".`);
  }

  return offerType;
}

function parseOptionalBoolean(value: string | undefined) {
  if (!value) {
    return undefined;
  }

  const normalized = normalizeImportKey(value);

  if (['true', 'yes', 'y', '1', 'active', 'enabled'].includes(normalized)) {
    return true;
  }

  if (['false', 'no', 'n', '0', 'inactive', 'disabled'].includes(normalized)) {
    return false;
  }

  return undefined;
}

function readRequiredText(row: Record<string, unknown>, aliases: string[], rowNumber: number, label: string) {
  const value = readOptionalText(row, aliases);

  if (!value) {
    throw new Error(`Row ${rowNumber}: ${label} is required.`);
  }

  return value;
}

function readOptionalText(row: Record<string, unknown>, aliases: string[]) {
  const value = readCell(row, aliases);

  if (value === undefined || value === null) {
    return undefined;
  }

  const text = String(value).trim();

  return text || undefined;
}

function readRequiredNumber(row: Record<string, unknown>, aliases: string[], rowNumber: number, label: string) {
  const value = readOptionalNumber(row, aliases, rowNumber, label);

  if (value === undefined) {
    throw new Error(`Row ${rowNumber}: ${label} is required.`);
  }

  return value;
}

function readOptionalNumber(row: Record<string, unknown>, aliases: string[], rowNumber: number, label: string) {
  const rawValue = readCell(row, aliases);

  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return undefined;
  }

  const value =
    typeof rawValue === 'number'
      ? rawValue
      : Number(String(rawValue).replace(/[^0-9.-]/g, ''));

  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Row ${rowNumber}: ${label} must be a valid non-negative number.`);
  }

  return value;
}

function readCell(row: Record<string, unknown>, aliases: string[]) {
  const normalizedRow = new Map(
    Object.entries(row).map(([key, value]) => [normalizeImportKey(key), value]),
  );

  for (const alias of aliases) {
    const value = normalizedRow.get(normalizeImportKey(alias));

    if (value !== undefined && value !== null && String(value).trim() !== '') {
      return value;
    }
  }

  return undefined;
}

function isEmptyImportRow(row: Record<string, unknown>) {
  return Object.values(row).every((value) => value === undefined || value === null || String(value).trim() === '');
}

function normalizeImportKey(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function getFileExtension(fileName: string) {
  return fileName.split('.').pop()?.toLowerCase() || '';
}

function isUploadFile(value: FormDataEntryValue | null): value is File {
  return typeof File !== 'undefined' && value instanceof File;
}
