import {
  InventoryCategory,
  InventoryMovementType,
  InventoryOfferType,
  Prisma,
} from '@prisma/client';

import { db } from '@/lib/db';

const DEFAULT_LOCATION = {
  name: 'Main Atelier',
  code: 'MAIN',
};

type ProductInput = {
  sku: string;
  name: string;
  description?: string;
  category: InventoryCategory;
  offerType: InventoryOfferType;
  unitOfMeasure: string;
  price: Prisma.Decimal | string | number;
  costPrice?: Prisma.Decimal | string | number | null;
  imageUrl?: string | null;
  minStockLevel: number;
  initialQuantity?: number;
  active?: boolean;
};

type ProductUpdateInput = Omit<ProductInput, 'initialQuantity'>;

type ProductImageInput = {
  data: Uint8Array<ArrayBuffer>;
  mimeType: string;
  sizeBytes: number;
};

export type ProductImportInput = ProductInput & {
  active?: boolean;
};

type DashboardFilters = {
  search?: string;
  status?: 'active' | 'inactive' | 'low';
};

type StorefrontFilters = {
  search?: string;
  category?: string;
  offerType?: string;
  sort?: string;
  limit?: number;
};

export type StorefrontProduct = ReturnType<typeof toStorefrontProduct>;

type StockAdjustmentInput = {
  productId: string;
  locationId?: string;
  adjustment: number;
  movementType: InventoryMovementType;
  reason: string;
  notes?: string;
  sourceType?: string;
  sourceRecord?: string;
  idempotencyKey?: string;
  createdBy?: string;
};

export async function ensureDefaultLocation() {
  return db.inventoryLocation.upsert({
    where: { code: DEFAULT_LOCATION.code },
    update: {},
    create: DEFAULT_LOCATION,
  });
}

export async function getInventoryDashboard(filters: DashboardFilters = {}) {
  const where = buildAdminProductWhere(filters);

  const [products, locations, movements] = await Promise.all([
    db.inventoryProduct.findMany({
      where,
      orderBy: [{ active: 'desc' }, { updatedAt: 'desc' }],
      include: productBalanceInclude,
    }),
    db.inventoryLocation.findMany({
      where: { active: true },
      orderBy: { name: 'asc' },
    }),
    db.inventoryStockMovement.findMany({
      take: 20,
      orderBy: { createdAt: 'desc' },
      include: {
        product: true,
        location: true,
      },
    }),
  ]);

  const allProducts = await db.inventoryProduct.findMany({
    include: productBalanceInclude,
  });

  const totalSkuCount = allProducts.filter((product) => product.active).length;
  const totalOnHand = allProducts.reduce(
    (sum, product) => sum + product.balances.reduce((inner, balance) => inner + balance.onHand, 0),
    0,
  );
  const lowStockProducts = allProducts.filter((product) => {
    const available = getAvailable(product);
    return product.active && available <= product.minStockLevel;
  });
  const inventoryValue = allProducts.reduce((sum, product) => {
    const available = product.balances.reduce((inner, balance) => inner + balance.available, 0);
    const cost = product.costPrice ?? product.price;
    return sum + Number(cost) * available;
  }, 0);

  return {
    products: filters.status === 'low' ? products.filter(isLowStock) : products,
    locations,
    movements,
    metrics: {
      totalSkuCount,
      totalOnHand,
      lowStockCount: lowStockProducts.length,
      inventoryValue,
    },
    lowStockProducts,
  };
}

export async function createInventoryProduct(input: ProductInput) {
  const defaultLocation = await ensureDefaultLocation();
  const initialQuantity = input.initialQuantity ?? 0;

  if (initialQuantity < 0) {
    throw new Error('Initial quantity cannot be negative.');
  }

  return db.$transaction(async (tx) => {
    const product = await tx.inventoryProduct.create({
      data: {
        sku: input.sku,
        name: input.name,
        description: input.description || null,
        category: input.category,
        offerType: input.offerType,
        unitOfMeasure: input.unitOfMeasure,
        price: input.price,
        costPrice: input.costPrice ?? null,
        imageUrl: input.imageUrl || null,
        minStockLevel: input.minStockLevel,
        active: input.active ?? true,
      },
    });

    await tx.inventoryStockBalance.create({
      data: {
        productId: product.id,
        locationId: defaultLocation.id,
        onHand: initialQuantity,
        available: initialQuantity,
      },
    });

    if (initialQuantity > 0) {
      await tx.inventoryStockMovement.create({
        data: {
          referenceNumber: makeReferenceNumber('OPEN'),
          productId: product.id,
          locationId: defaultLocation.id,
          movementType: InventoryMovementType.OPENING_BALANCE,
          change: initialQuantity,
          balanceAfter: initialQuantity,
          reason: 'Opening balance',
        },
      });
    }

    return product;
  });
}

export async function updateInventoryProduct(productId: string, input: ProductUpdateInput) {
  return db.inventoryProduct.update({
    where: { id: productId },
    data: {
      sku: input.sku,
      name: input.name,
      description: input.description || null,
      category: input.category,
      offerType: input.offerType,
      unitOfMeasure: input.unitOfMeasure,
      price: input.price,
      costPrice: input.costPrice ?? null,
      imageUrl: input.imageUrl || null,
      minStockLevel: input.minStockLevel,
    },
  });
}

export async function attachInventoryProductImage(productId: string, image: ProductImageInput) {
  const imageUpdatedAt = new Date();

  return db.inventoryProduct.update({
    where: { id: productId },
    data: {
      imageData: image.data,
      imageMimeType: image.mimeType,
      imageSizeBytes: image.sizeBytes,
      imageUpdatedAt,
      imageUrl: getProductImageUrl(productId, imageUpdatedAt),
    },
  });
}

export async function getInventoryProductImage(productId: string) {
  return db.inventoryProduct.findUnique({
    where: { id: productId },
    select: {
      imageData: true,
      imageMimeType: true,
      imageSizeBytes: true,
      imageUpdatedAt: true,
    },
  });
}

export async function setInventoryProductActive(productId: string, active: boolean) {
  return db.inventoryProduct.update({
    where: { id: productId },
    data: { active },
  });
}

export async function getInventoryProductDetails(productId: string) {
  return db.inventoryProduct.findUnique({
    where: { id: productId },
    include: {
      ...productBalanceInclude,
      movements: {
        take: 100,
        orderBy: { createdAt: 'desc' },
        include: {
          location: true,
        },
      },
    },
  });
}

export async function adjustInventoryStock(input: StockAdjustmentInput) {
  if (input.adjustment === 0) {
    throw new Error('Adjustment cannot be zero.');
  }

  const location =
    input.locationId
      ? await db.inventoryLocation.findUnique({ where: { id: input.locationId } })
      : await ensureDefaultLocation();

  if (!location) {
    throw new Error('Inventory location not found.');
  }

  return db.$transaction(async (tx) => {
    const product = await tx.inventoryProduct.findUnique({
      where: { id: input.productId },
    });

    if (!product) {
      throw new Error('Product not found.');
    }

    const balance = await tx.inventoryStockBalance.upsert({
      where: {
        productId_locationId: {
          productId: product.id,
          locationId: location.id,
        },
      },
      update: {},
      create: {
        productId: product.id,
        locationId: location.id,
      },
    });

    const nextOnHand = balance.onHand + input.adjustment;

    if (nextOnHand < 0) {
      throw new Error('Insufficient stock available.');
    }

    const nextAvailable = nextOnHand - balance.reserved - balance.damaged;

    if (nextAvailable < 0) {
      throw new Error('Adjustment would make available stock negative.');
    }

    const updatedBalance = await tx.inventoryStockBalance.update({
      where: { id: balance.id },
      data: {
        onHand: nextOnHand,
        available: nextAvailable,
      },
    });

    const movement = await tx.inventoryStockMovement.create({
      data: {
        referenceNumber: makeReferenceNumber('MOV'),
        productId: product.id,
        locationId: location.id,
        movementType: input.movementType,
        change: input.adjustment,
        balanceAfter: nextOnHand,
        reason: input.reason,
        notes: input.notes || null,
        sourceType: input.sourceType || null,
        sourceRecord: input.sourceRecord || null,
        idempotencyKey: input.idempotencyKey || null,
        createdBy: input.createdBy || null,
      },
    });

    return { product, balance: updatedBalance, movement };
  });
}

export async function listInventoryProducts() {
  return db.inventoryProduct.findMany({
    orderBy: [{ active: 'desc' }, { name: 'asc' }],
    include: productBalanceInclude,
  });
}

export async function importInventoryProducts(rows: ProductImportInput[]) {
  if (rows.length === 0) {
    throw new Error('Import file has no product rows.');
  }

  const existingProducts = await db.inventoryProduct.findMany({
    where: {
      sku: {
        in: rows.map((row) => row.sku),
      },
    },
    include: productBalanceInclude,
  });
  const existingBySku = new Map(existingProducts.map((product) => [product.sku, product]));
  let created = 0;
  let updated = 0;
  let stockAdjusted = 0;

  for (const row of rows) {
    const existing = existingBySku.get(row.sku);

    if (!existing) {
      const product = await createInventoryProduct(row);

      if (row.active === false) {
        await setInventoryProductActive(product.id, false);
      }

      created += 1;
      continue;
    }

    const product = await db.inventoryProduct.update({
      where: { id: existing.id },
      data: {
        name: row.name,
        description: row.description || null,
        category: row.category,
        offerType: row.offerType,
        unitOfMeasure: row.unitOfMeasure,
        price: row.price,
        costPrice: row.costPrice ?? null,
        imageUrl: row.imageUrl || existing.imageUrl,
        minStockLevel: row.minStockLevel,
        active: row.active ?? existing.active,
      },
    });
    updated += 1;

    if (row.initialQuantity !== undefined) {
      const currentAvailable = getAvailable(existing);
      const adjustment = row.initialQuantity - currentAvailable;

      if (adjustment !== 0) {
        await adjustInventoryStock({
          productId: product.id,
          adjustment,
          movementType: InventoryMovementType.STOCKTAKE_CORRECTION,
          reason: 'Inventory import stock count',
          sourceType: 'inventory_import',
          createdBy: 'admin-import',
        });
        stockAdjusted += 1;
      }
    }
  }

  return {
    created,
    updated,
    stockAdjusted,
    total: rows.length,
  };
}

export async function getStorefrontProducts(filters: StorefrontFilters = {}) {
  const where = buildStorefrontProductWhere(filters);
  const orderBy = getStorefrontOrder(filters.sort);

  const products = await db.inventoryProduct.findMany({
    where,
    orderBy,
    take: filters.limit,
    include: productBalanceInclude,
  });

  return products.map(toStorefrontProduct);
}

export async function getStorefrontProduct(productId: string) {
  const product = await db.inventoryProduct.findFirst({
    where: {
      id: productId,
      active: true,
      NOT: {
        offerType: InventoryOfferType.MATERIAL,
      },
    },
    include: productBalanceInclude,
  });

  return product ? toStorefrontProduct(product) : null;
}

export function toStorefrontProduct(
  product: Prisma.InventoryProductGetPayload<{
    include: typeof productBalanceInclude;
  }>,
) {
  const available = getAvailable(product);
  const lowStock = product.active && available <= product.minStockLevel;
  const offerType = toStorefrontOfferType(product.offerType);

  return {
    id: product.id,
    sku: product.sku,
    name: product.name,
    category: formatCategory(product.category),
    categoryKey: categoryToSlug(product.category),
    offerType,
    offerTypeLabel: formatOfferType(product.offerType),
    price: Number(product.price),
    priceDescription: getPriceDescription(product.offerType, Number(product.price)),
    description: product.description ?? undefined,
    imageUrl: product.imageUrl || undefined,
    available,
    minStockLevel: product.minStockLevel,
    lowStock,
    isAvailable: product.offerType === InventoryOfferType.COMMISSION || available > 0,
  };
}

export function getAvailable(
  product: Prisma.InventoryProductGetPayload<{
    include: typeof productBalanceInclude;
  }>,
) {
  return product.balances.reduce((sum, balance) => sum + balance.available, 0);
}

export function makeReferenceNumber(prefix: string) {
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${Date.now()}-${random}`;
}

export function getProductImageUrl(productId: string, updatedAt = new Date()) {
  return `/api/inventory/products/${productId}/image?v=${updatedAt.getTime()}`;
}

const productBalanceInclude = {
  balances: {
    include: {
      location: true,
    },
  },
} satisfies Prisma.InventoryProductInclude;

function buildAdminProductWhere(filters: DashboardFilters): Prisma.InventoryProductWhereInput {
  const where: Prisma.InventoryProductWhereInput = {};

  if (filters.search) {
    where.OR = [
      { sku: { contains: filters.search, mode: 'insensitive' } },
      { name: { contains: filters.search, mode: 'insensitive' } },
      { description: { contains: filters.search, mode: 'insensitive' } },
    ];
  }

  if (filters.status === 'active') {
    where.active = true;
  }

  if (filters.status === 'inactive') {
    where.active = false;
  }

  return where;
}

function buildStorefrontProductWhere(filters: StorefrontFilters): Prisma.InventoryProductWhereInput {
  const where: Prisma.InventoryProductWhereInput = {
    active: true,
    NOT: {
      offerType: InventoryOfferType.MATERIAL,
    },
  };

  if (filters.search) {
    where.OR = [
      { sku: { contains: filters.search, mode: 'insensitive' } },
      { name: { contains: filters.search, mode: 'insensitive' } },
      { description: { contains: filters.search, mode: 'insensitive' } },
    ];
  }

  const category = categorySlugToEnum(filters.category);
  if (category) {
    where.category = category;
  }

  const offerType = offerTypeSlugToEnum(filters.offerType);
  if (offerType) {
    where.offerType = offerType;
  }

  return where;
}

function getStorefrontOrder(sort?: string): Prisma.InventoryProductOrderByWithRelationInput[] {
  if (sort === 'price_asc') {
    return [{ price: 'asc' }, { name: 'asc' }];
  }

  if (sort === 'price_desc') {
    return [{ price: 'desc' }, { name: 'asc' }];
  }

  return [{ createdAt: 'desc' }];
}

function isLowStock(
  product: Prisma.InventoryProductGetPayload<{
    include: typeof productBalanceInclude;
  }>,
) {
  return product.active && getAvailable(product) <= product.minStockLevel;
}

function categorySlugToEnum(value?: string) {
  const map: Record<string, InventoryCategory> = {
    millinery: InventoryCategory.MILLINERY,
    'beaded-jewellery': InventoryCategory.BEADED_JEWELLERY,
    costumes: InventoryCategory.COSTUMES,
    bridal: InventoryCategory.BRIDAL,
    'raw-material': InventoryCategory.RAW_MATERIAL,
    other: InventoryCategory.OTHER,
  };

  return value ? map[value] : undefined;
}

function offerTypeSlugToEnum(value?: string) {
  const map: Record<string, InventoryOfferType> = {
    buy: InventoryOfferType.BUY,
    hire: InventoryOfferType.HIRE,
    commission: InventoryOfferType.COMMISSION,
    material: InventoryOfferType.MATERIAL,
  };

  return value ? map[value] : undefined;
}

function categoryToSlug(value: InventoryCategory) {
  return value.toLowerCase().replaceAll('_', '-');
}

function formatCategory(value: InventoryCategory) {
  return labelize(value);
}

function formatOfferType(value: InventoryOfferType) {
  return labelize(value);
}

function getPriceDescription(offerType: InventoryOfferType, price: number) {
  if (offerType === InventoryOfferType.HIRE) {
    return `Hire from ${formatMoney(price)} + deposit`;
  }

  if (offerType === InventoryOfferType.COMMISSION) {
    return `Starting from ${formatMoney(price)}`;
  }

  return undefined;
}

function toStorefrontOfferType(value: InventoryOfferType): 'buy' | 'hire' | 'commission' {
  if (value === InventoryOfferType.HIRE) {
    return 'hire';
  }

  if (value === InventoryOfferType.COMMISSION) {
    return 'commission';
  }

  return 'buy';
}

function formatMoney(value: number) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(value);
}

function labelize(value: string) {
  return value
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
