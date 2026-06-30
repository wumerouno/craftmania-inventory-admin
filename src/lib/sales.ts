import { InventoryPaymentStatus, type Prisma } from '@prisma/client';

import { db } from '@/lib/db';

export const salesRanges = ['7', '30', '90', 'all'] as const;
export type SalesRange = (typeof salesRanges)[number];

const salesOrderInclude = {
  items: {
    include: {
      product: {
        select: {
          id: true,
          sku: true,
          name: true,
        },
      },
    },
  },
} satisfies Prisma.InventoryOrderInclude;

type SalesOrder = Prisma.InventoryOrderGetPayload<{
  include: typeof salesOrderInclude;
}>;

export type SalesDashboard = Awaited<ReturnType<typeof getSalesDashboard>>;

export function parseSalesRange(value: string | undefined): SalesRange {
  return salesRanges.includes(value as SalesRange) ? (value as SalesRange) : '30';
}

export async function getSalesDashboard(range: SalesRange = '30') {
  const rangeStart = getRangeStart(range);
  const createdAtFilter = rangeStart ? { gte: rangeStart } : undefined;
  const rangeWhere = createdAtFilter ? { createdAt: createdAtFilter } : {};

  const [orders, recentPaidOrders] = await Promise.all([
    db.inventoryOrder.findMany({
      where: rangeWhere,
      orderBy: { createdAt: 'asc' },
      include: salesOrderInclude,
    }),
    db.inventoryOrder.findMany({
      where: {
        ...rangeWhere,
        paymentStatus: InventoryPaymentStatus.PAID,
      },
      take: 12,
      orderBy: { createdAt: 'desc' },
      include: salesOrderInclude,
    }),
  ]);

  const paidOrders = orders.filter((order) => order.paymentStatus === InventoryPaymentStatus.PAID);
  const pendingOrders = orders.filter((order) => order.paymentStatus === InventoryPaymentStatus.PENDING);
  const failedOrders = orders.filter((order) => order.paymentStatus === InventoryPaymentStatus.FAILED);
  const paidRevenue = paidOrders.reduce((sum, order) => sum + Number(order.totalAmount), 0);
  const paidUnits = paidOrders.reduce(
    (sum, order) => sum + order.items.reduce((inner, item) => inner + item.quantity, 0),
    0,
  );

  return {
    range,
    rangeLabel: getRangeLabel(range),
    generatedAt: new Date(),
    metrics: {
      paidRevenue,
      paidOrderCount: paidOrders.length,
      pendingOrderCount: pendingOrders.length,
      failedOrderCount: failedOrders.length,
      averageOrderValue: paidOrders.length ? paidRevenue / paidOrders.length : 0,
      unitsSold: paidUnits,
      totalOrderCount: orders.length,
    },
    revenueTrend: buildRevenueTrend(paidOrders, range),
    topProducts: buildTopProducts(paidOrders),
    paymentMethods: buildPaymentMethodSummary(paidOrders),
    recentPaidOrders,
  };
}

function getRangeStart(range: SalesRange) {
  if (range === 'all') {
    return undefined;
  }

  const days = Number(range);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));

  return start;
}

function getRangeLabel(range: SalesRange) {
  if (range === 'all') {
    return 'All time';
  }

  return `Last ${range} days`;
}

function buildRevenueTrend(orders: SalesOrder[], range: SalesRange) {
  const buckets = new Map<string, { label: string; revenue: number; orders: number }>();

  for (const order of orders) {
    const key = range === 'all' ? formatMonthKey(order.createdAt) : formatDayKey(order.createdAt);
    const current = buckets.get(key) ?? {
      label: key,
      revenue: 0,
      orders: 0,
    };

    current.revenue += Number(order.totalAmount);
    current.orders += 1;
    buckets.set(key, current);
  }

  return Array.from(buckets.values()).slice(-14);
}

function buildTopProducts(orders: SalesOrder[]) {
  const products = new Map<
    string,
    {
      productId: string;
      sku: string;
      name: string;
      units: number;
      revenue: number;
    }
  >();

  for (const order of orders) {
    for (const item of order.items) {
      const current = products.get(item.productId) ?? {
        productId: item.productId,
        sku: item.sku,
        name: item.productName,
        units: 0,
        revenue: 0,
      };

      current.units += item.quantity;
      current.revenue += Number(item.priceAtPurchase) * item.quantity;
      products.set(item.productId, current);
    }
  }

  return Array.from(products.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);
}

function buildPaymentMethodSummary(orders: SalesOrder[]) {
  const methods = new Map<string, { method: string; orders: number; revenue: number }>();

  for (const order of orders) {
    const method = order.paymentMethod || 'unknown';
    const current = methods.get(method) ?? {
      method,
      orders: 0,
      revenue: 0,
    };

    current.orders += 1;
    current.revenue += Number(order.totalAmount);
    methods.set(method, current);
  }

  return Array.from(methods.values()).sort((a, b) => b.revenue - a.revenue);
}

function formatDayKey(date: Date) {
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
  });
}

function formatMonthKey(date: Date) {
  return date.toLocaleDateString('en-GB', {
    month: 'short',
    year: 'numeric',
  });
}
