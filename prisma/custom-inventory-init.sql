DO $$
BEGIN
  CREATE TYPE "InventoryCategory" AS ENUM (
    'MILLINERY',
    'BEADED_JEWELLERY',
    'COSTUMES',
    'BRIDAL',
    'RAW_MATERIAL',
    'OTHER'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "InventoryOfferType" AS ENUM (
    'BUY',
    'HIRE',
    'COMMISSION',
    'MATERIAL'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "InventoryMovementType" AS ENUM (
    'OPENING_BALANCE',
    'PURCHASE_RECEIPT',
    'SALE',
    'CUSTOMER_RETURN',
    'RENTAL_CHECKOUT',
    'RENTAL_RETURN',
    'ADJUSTMENT_INCREASE',
    'ADJUSTMENT_DECREASE',
    'DAMAGE',
    'WRITE_OFF',
    'STOCKTAKE_CORRECTION'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "InventoryProduct" (
  "id" TEXT NOT NULL,
  "sku" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "category" "InventoryCategory" NOT NULL DEFAULT 'OTHER',
  "offerType" "InventoryOfferType" NOT NULL DEFAULT 'BUY',
  "unitOfMeasure" TEXT NOT NULL DEFAULT 'pcs',
  "price" DECIMAL(12,2) NOT NULL,
  "costPrice" DECIMAL(12,2),
  "minStockLevel" INTEGER NOT NULL DEFAULT 5,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryProduct_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "InventoryLocation" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryLocation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "InventoryStockBalance" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "onHand" INTEGER NOT NULL DEFAULT 0,
  "reserved" INTEGER NOT NULL DEFAULT 0,
  "damaged" INTEGER NOT NULL DEFAULT 0,
  "available" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryStockBalance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "InventoryStockMovement" (
  "id" TEXT NOT NULL,
  "referenceNumber" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "movementType" "InventoryMovementType" NOT NULL,
  "change" INTEGER NOT NULL,
  "balanceAfter" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "notes" TEXT,
  "sourceType" TEXT,
  "sourceRecord" TEXT,
  "idempotencyKey" TEXT,
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InventoryStockMovement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "InventoryProduct_sku_key" ON "InventoryProduct"("sku");
CREATE INDEX IF NOT EXISTS "InventoryProduct_category_idx" ON "InventoryProduct"("category");
CREATE INDEX IF NOT EXISTS "InventoryProduct_offerType_idx" ON "InventoryProduct"("offerType");
CREATE INDEX IF NOT EXISTS "InventoryProduct_active_idx" ON "InventoryProduct"("active");

CREATE UNIQUE INDEX IF NOT EXISTS "InventoryLocation_name_key" ON "InventoryLocation"("name");
CREATE UNIQUE INDEX IF NOT EXISTS "InventoryLocation_code_key" ON "InventoryLocation"("code");

CREATE UNIQUE INDEX IF NOT EXISTS "InventoryStockBalance_productId_locationId_key" ON "InventoryStockBalance"("productId", "locationId");
CREATE INDEX IF NOT EXISTS "InventoryStockBalance_locationId_idx" ON "InventoryStockBalance"("locationId");

CREATE UNIQUE INDEX IF NOT EXISTS "InventoryStockMovement_referenceNumber_key" ON "InventoryStockMovement"("referenceNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "InventoryStockMovement_idempotencyKey_key" ON "InventoryStockMovement"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "InventoryStockMovement_productId_createdAt_idx" ON "InventoryStockMovement"("productId", "createdAt");
CREATE INDEX IF NOT EXISTS "InventoryStockMovement_locationId_createdAt_idx" ON "InventoryStockMovement"("locationId", "createdAt");
CREATE INDEX IF NOT EXISTS "InventoryStockMovement_movementType_idx" ON "InventoryStockMovement"("movementType");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'InventoryStockBalance_productId_fkey'
  ) THEN
    ALTER TABLE "InventoryStockBalance"
      ADD CONSTRAINT "InventoryStockBalance_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "InventoryProduct"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'InventoryStockBalance_locationId_fkey'
  ) THEN
    ALTER TABLE "InventoryStockBalance"
      ADD CONSTRAINT "InventoryStockBalance_locationId_fkey"
      FOREIGN KEY ("locationId") REFERENCES "InventoryLocation"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'InventoryStockMovement_productId_fkey'
  ) THEN
    ALTER TABLE "InventoryStockMovement"
      ADD CONSTRAINT "InventoryStockMovement_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "InventoryProduct"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'InventoryStockMovement_locationId_fkey'
  ) THEN
    ALTER TABLE "InventoryStockMovement"
      ADD CONSTRAINT "InventoryStockMovement_locationId_fkey"
      FOREIGN KEY ("locationId") REFERENCES "InventoryLocation"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
