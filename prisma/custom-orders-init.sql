DO $$
BEGIN
  CREATE TYPE "InventoryPaymentStatus" AS ENUM (
    'PENDING',
    'PAID',
    'FAILED'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "InventoryOrderStatus" AS ENUM (
    'NEW',
    'PROCESSING',
    'FULFILLED',
    'CANCELLED'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "InventoryProduct"
  ADD COLUMN IF NOT EXISTS "imageUrl" TEXT;

CREATE TABLE IF NOT EXISTS "InventoryOrder" (
  "id" TEXT NOT NULL,
  "orderNumber" TEXT NOT NULL,
  "customerName" TEXT NOT NULL,
  "customerEmail" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "city" TEXT NOT NULL,
  "paymentMethod" TEXT NOT NULL,
  "paymentStatus" "InventoryPaymentStatus" NOT NULL DEFAULT 'PENDING',
  "orderStatus" "InventoryOrderStatus" NOT NULL DEFAULT 'NEW',
  "totalAmount" DECIMAL(12,2) NOT NULL,
  "paystackReference" TEXT,
  "stockDeductedAt" TIMESTAMP(3),
  "adminNotifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "InventoryOrderItem" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "sku" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "priceAtPurchase" DECIMAL(12,2) NOT NULL,
  "selectedVariations" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InventoryOrderItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "InventoryOrder_orderNumber_key" ON "InventoryOrder"("orderNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "InventoryOrder_paystackReference_key" ON "InventoryOrder"("paystackReference");
CREATE INDEX IF NOT EXISTS "InventoryOrder_paymentStatus_createdAt_idx" ON "InventoryOrder"("paymentStatus", "createdAt");
CREATE INDEX IF NOT EXISTS "InventoryOrder_orderStatus_createdAt_idx" ON "InventoryOrder"("orderStatus", "createdAt");
CREATE INDEX IF NOT EXISTS "InventoryOrder_customerEmail_idx" ON "InventoryOrder"("customerEmail");

CREATE INDEX IF NOT EXISTS "InventoryOrderItem_orderId_idx" ON "InventoryOrderItem"("orderId");
CREATE INDEX IF NOT EXISTS "InventoryOrderItem_productId_idx" ON "InventoryOrderItem"("productId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'InventoryOrderItem_orderId_fkey'
  ) THEN
    ALTER TABLE "InventoryOrderItem"
      ADD CONSTRAINT "InventoryOrderItem_orderId_fkey"
      FOREIGN KEY ("orderId") REFERENCES "InventoryOrder"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'InventoryOrderItem_productId_fkey'
  ) THEN
    ALTER TABLE "InventoryOrderItem"
      ADD CONSTRAINT "InventoryOrderItem_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "InventoryProduct"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
