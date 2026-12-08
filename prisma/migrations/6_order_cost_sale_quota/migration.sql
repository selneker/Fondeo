-- Split the upstream cost from the reseller sale price, and remember the quota day
-- so a refund releases exactly the unit that was consumed.
ALTER TABLE "orders" ADD COLUMN "costPrice" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "orders" ADD COLUMN "salePrice" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "orders" ADD COLUMN "quotaDay" DATE;
ALTER TABLE "orders" ADD COLUMN "quotaReleasedAt" TIMESTAMP(3);

-- Existing rows were priced on one side only; keep the historic unit price on both.
UPDATE "orders" SET "costPrice" = "unitPrice", "salePrice" = "unitPrice";

ALTER TABLE "orders" ALTER COLUMN "costPrice" DROP DEFAULT;
ALTER TABLE "orders" ALTER COLUMN "salePrice" DROP DEFAULT;