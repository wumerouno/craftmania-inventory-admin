import {
  InventoryMovementType,
  InventoryOfferType,
  InventoryOrderStatus,
  InventoryPaymentStatus,
  Prisma,
} from '@prisma/client';

import { db } from '@/lib/db';
import { ensureDefaultLocation, makeReferenceNumber } from '@/lib/inventory';
import { sendAdminWhatsAppText } from '@/lib/whatsapp';

type CreateOrderInput = {
  customerName: string;
  customerEmail: string;
  phone: string;
  address: string;
  city: string;
  paymentMethod: string;
  notifyAdmin?: boolean;
  items: Array<{
    productId: string;
    quantity: number;
    selectedVariations?: unknown;
  }>;
};

type MarkPaidInput = {
  orderId: string;
  paystackReference?: string;
  createdBy?: string;
};

const orderInclude = {
  items: {
    include: {
      product: true,
    },
  },
} satisfies Prisma.InventoryOrderInclude;

const PAYSTACK_RESERVATION_EXPIRY_MINUTES = 60;

export async function createInventoryOrder(input: CreateOrderInput) {
  if (input.paymentMethod.toLowerCase() === 'paystack') {
    await releaseExpiredPaystackReservations();
  }

  const items = input.items
    .map((item) => ({
      ...item,
      quantity: Number(item.quantity),
    }))
    .filter((item) => item.productId && Number.isInteger(item.quantity) && item.quantity > 0);

  if (items.length === 0) {
    throw new Error('Cart is empty.');
  }

  const location = await ensureDefaultLocation();
  const order = await db.$transaction(async (tx) => {
    const products = await tx.inventoryProduct.findMany({
      where: {
        id: { in: items.map((item) => item.productId) },
        active: true,
      },
      include: {
        balances: true,
      },
    });
    const productsById = new Map(products.map((product) => [product.id, product]));
    let totalAmount = 0;
    const stockReservations: Array<{ productId: string; productName: string; quantity: number }> = [];

    const orderItems = items.map((item) => {
      const product = productsById.get(item.productId);

      if (!product) {
        throw new Error('One of the items in your cart is no longer available.');
      }

      const available = product.balances.reduce((sum, balance) => sum + balance.available, 0);

      if (isStockTrackedOfferType(product.offerType) && available < item.quantity) {
        throw new Error(`${product.name} has only ${available} unit(s) available.`);
      }

      if (isStockTrackedOfferType(product.offerType)) {
        stockReservations.push({
          productId: product.id,
          productName: product.name,
          quantity: item.quantity,
        });
      }

      const price = Number(product.price);
      totalAmount += price * item.quantity;

      return {
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        quantity: item.quantity,
        priceAtPurchase: product.price,
        selectedVariations: normalizeJson(item.selectedVariations),
      };
    });

    for (const reservation of stockReservations) {
      const balance = await tx.inventoryStockBalance.upsert({
        where: {
          productId_locationId: {
            productId: reservation.productId,
            locationId: location.id,
          },
        },
        update: {},
        create: {
          productId: reservation.productId,
          locationId: location.id,
        },
      });

      const reserved = await tx.inventoryStockBalance.updateMany({
        where: {
          id: balance.id,
          available: { gte: reservation.quantity },
        },
        data: {
          available: { decrement: reservation.quantity },
          reserved: { increment: reservation.quantity },
        },
      });

      if (reserved.count !== 1) {
        throw new Error(`${reservation.productName} has insufficient stock available.`);
      }
    }

    return tx.inventoryOrder.create({
      data: {
        orderNumber: makeReferenceNumber('CMH'),
        customerName: input.customerName,
        customerEmail: input.customerEmail.trim().toLowerCase(),
        phone: input.phone,
        address: input.address,
        city: input.city,
        paymentMethod: input.paymentMethod,
        totalAmount: new Prisma.Decimal(totalAmount),
        items: {
          create: orderItems,
        },
      },
      include: orderInclude,
    });
  });

  if (input.notifyAdmin ?? shouldNotifyForPendingOrder(input.paymentMethod)) {
    await notifyAdminNewOrder(order.id);
  }

  return order;
}

export async function markInventoryOrderPaid(input: MarkPaidInput) {
  const location = await ensureDefaultLocation();

  const result = await db.$transaction(async (tx) => {
    const order = await tx.inventoryOrder.findUnique({
      where: { id: input.orderId },
      include: orderInclude,
    });

    if (!order) {
      throw new Error('Order not found.');
    }

    if (order.paymentStatus === InventoryPaymentStatus.PAID) {
      return { order, alreadyPaid: true };
    }

    for (const item of order.items) {
      if (!isStockTrackedOfferType(item.product.offerType)) {
        continue;
      }

      const movementType =
        item.product.offerType === InventoryOfferType.HIRE
          ? InventoryMovementType.RENTAL_CHECKOUT
          : InventoryMovementType.SALE;
      const idempotencyKey = `order:${order.id}:item:${item.id}:paid`;
      const existingMovement = await tx.inventoryStockMovement.findUnique({
        where: { idempotencyKey },
      });

      if (existingMovement) {
        continue;
      }

      const balance = await tx.inventoryStockBalance.upsert({
        where: {
          productId_locationId: {
            productId: item.productId,
            locationId: location.id,
          },
        },
        update: {},
        create: {
          productId: item.productId,
          locationId: location.id,
        },
      });

      const reservedQuantity = Math.min(balance.reserved, item.quantity);
      const unreservedQuantity = item.quantity - reservedQuantity;
      const nextOnHand = balance.onHand - item.quantity;
      const nextReserved = balance.reserved - reservedQuantity;
      const nextAvailable = balance.available - unreservedQuantity;

      if (nextOnHand < 0 || nextAvailable < 0) {
        throw new Error(`${item.productName} has insufficient stock for this order.`);
      }

      await tx.inventoryStockBalance.update({
        where: { id: balance.id },
        data: {
          onHand: nextOnHand,
          reserved: nextReserved,
          available: nextAvailable,
        },
      });

      await tx.inventoryStockMovement.create({
        data: {
          referenceNumber: makeReferenceNumber('SALE'),
          productId: item.productId,
          locationId: location.id,
          movementType,
          change: -item.quantity,
          balanceAfter: nextOnHand,
          reason: `Order ${order.orderNumber} paid`,
          sourceType: 'order',
          sourceRecord: order.id,
          idempotencyKey,
          createdBy: input.createdBy || 'checkout',
        },
      });
    }

    const updatedOrder = await tx.inventoryOrder.update({
      where: { id: order.id },
      data: {
        paymentStatus: InventoryPaymentStatus.PAID,
        orderStatus: InventoryOrderStatus.PROCESSING,
        stockDeductedAt: new Date(),
        ...(input.paystackReference ? { paystackReference: input.paystackReference } : {}),
      },
      include: orderInclude,
    });

    return { order: updatedOrder, alreadyPaid: false };
  });

  if (!result.alreadyPaid) {
    await notifyAdminOrderPaid(result.order.id);
  }

  return result;
}

export async function releaseExpiredPaystackReservations(expiryMinutes = PAYSTACK_RESERVATION_EXPIRY_MINUTES) {
  const location = await ensureDefaultLocation();
  const cutoff = new Date(Date.now() - expiryMinutes * 60 * 1000);
  const expiredOrders = await db.inventoryOrder.findMany({
    where: {
      paymentMethod: 'paystack',
      paymentStatus: InventoryPaymentStatus.PENDING,
      orderStatus: InventoryOrderStatus.NEW,
      stockDeductedAt: null,
      createdAt: { lt: cutoff },
    },
    take: 50,
    orderBy: { createdAt: 'asc' },
    include: orderInclude,
  });
  let released = 0;

  for (const order of expiredOrders) {
    const didRelease = await db.$transaction(async (tx) => {
      const currentOrder = await tx.inventoryOrder.findUnique({
        where: { id: order.id },
        include: orderInclude,
      });

      if (
        !currentOrder ||
        currentOrder.paymentMethod !== 'paystack' ||
        currentOrder.paymentStatus !== InventoryPaymentStatus.PENDING ||
        currentOrder.orderStatus !== InventoryOrderStatus.NEW ||
        currentOrder.stockDeductedAt
      ) {
        return false;
      }

      for (const item of currentOrder.items) {
        if (!isStockTrackedOfferType(item.product.offerType)) {
          continue;
        }

        const balance = await tx.inventoryStockBalance.findUnique({
          where: {
            productId_locationId: {
              productId: item.productId,
              locationId: location.id,
            },
          },
        });

        if (!balance) {
          continue;
        }

        const releaseQuantity = Math.min(balance.reserved, item.quantity);

        if (releaseQuantity > 0) {
          await tx.inventoryStockBalance.update({
            where: { id: balance.id },
            data: {
              reserved: { decrement: releaseQuantity },
              available: { increment: releaseQuantity },
            },
          });
        }
      }

      await tx.inventoryOrder.update({
        where: { id: currentOrder.id },
        data: {
          paymentStatus: InventoryPaymentStatus.FAILED,
          orderStatus: InventoryOrderStatus.CANCELLED,
        },
      });

      return true;
    });

    if (didRelease) {
      released += 1;
    }
  }

  return { checked: expiredOrders.length, released };
}

export async function listRecentInventoryOrders(take = 12) {
  return db.inventoryOrder.findMany({
    take,
    orderBy: { createdAt: 'desc' },
    include: orderInclude,
  });
}

export async function listInventoryOrdersForCustomer(email: string) {
  return db.inventoryOrder.findMany({
    where: {
      customerEmail: {
        equals: email.trim().toLowerCase(),
        mode: 'insensitive',
      },
    },
    orderBy: { createdAt: 'desc' },
    include: orderInclude,
  });
}

export async function notifyAdminNewOrder(orderId: string) {
  const order = await db.inventoryOrder.findUnique({
    where: { id: orderId },
    include: orderInclude,
  });

  if (!order) {
    return;
  }

  const result = await sendAdminWhatsAppText(formatOrderMessage('New order received', order));

  if (result.sent) {
    await db.inventoryOrder.update({
      where: { id: order.id },
      data: { adminNotifiedAt: new Date() },
    });
  } else if (!result.skipped) {
    console.error('WhatsApp order notification failed:', result.reason);
  }
}

export async function notifyAdminOrderPaid(orderId: string) {
  const order = await db.inventoryOrder.findUnique({
    where: { id: orderId },
    include: orderInclude,
  });

  if (!order) {
    return;
  }

  const result = await sendAdminWhatsAppText(formatOrderMessage('Order paid', order));

  if (!result.sent && !result.skipped) {
    console.error('WhatsApp paid notification failed:', result.reason);
  }
}

function formatOrderMessage(
  title: string,
  order: Prisma.InventoryOrderGetPayload<{
    include: typeof orderInclude;
  }>,
) {
  const lines = [
    `Craftmania Hub: ${title}`,
    `Order: ${order.orderNumber}`,
    `Customer: ${order.customerName}`,
    `Phone: ${order.phone}`,
    `Email: ${order.customerEmail}`,
    `Payment: ${order.paymentMethod} / ${order.paymentStatus.toLowerCase()}`,
    `Total: ${formatMoney(Number(order.totalAmount))}`,
    'Items:',
    ...order.items.map((item) => `- ${item.quantity} x ${item.productName} (${item.sku})`),
  ];

  return lines.join('\n');
}

function normalizeJson(value: unknown) {
  if (value === undefined || value === null || value === '') {
    return Prisma.JsonNull;
  }

  return value as Prisma.InputJsonValue;
}

function isStockTrackedOfferType(offerType: InventoryOfferType) {
  return offerType !== InventoryOfferType.COMMISSION && offerType !== InventoryOfferType.MATERIAL;
}

function shouldNotifyForPendingOrder(paymentMethod: string) {
  return paymentMethod.toLowerCase() !== 'paystack';
}

function formatMoney(value: number) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(value);
}
