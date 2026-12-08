-- Deposit requests (mobile money by payer number, USDT by unique amount) and the
-- single-organization claim on a payer number.
CREATE TYPE "DepositMethod" AS ENUM ('MOBILE_MONEY', 'USDT_BEP20');
CREATE TYPE "DepositRequestStatus" AS ENUM ('PENDING', 'REVIEW', 'CREDITED', 'REJECTED', 'EXPIRED');
CREATE TYPE "MobileOperator" AS ENUM ('MVOLA', 'ORANGE_MONEY');

CREATE TABLE "payer_numbers" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "operator" "MobileOperator" NOT NULL,
    "number" TEXT NOT NULL,
    "name" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payer_numbers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payer_numbers_operator_number_key" ON "payer_numbers"("operator", "number");
CREATE INDEX "payer_numbers_orgId_idx" ON "payer_numbers"("orgId");

CREATE TABLE "deposit_requests" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "createdById" TEXT,
    "method" "DepositMethod" NOT NULL,
    "status" "DepositRequestStatus" NOT NULL DEFAULT 'PENDING',
    "operator" "MobileOperator",
    "payerNumber" TEXT,
    "payerName" TEXT,
    "expectedAmount" DECIMAL(18,6),
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "reviewReason" TEXT,
    "depositReference" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "deposit_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "deposit_requests_orgId_status_createdAt_idx" ON "deposit_requests"("orgId", "status", "createdAt");
CREATE INDEX "deposit_requests_status_expiresAt_idx" ON "deposit_requests"("status", "expiresAt");
CREATE INDEX "deposit_requests_operator_payerNumber_status_idx" ON "deposit_requests"("operator", "payerNumber", "status");

ALTER TABLE "payer_numbers" ADD CONSTRAINT "payer_numbers_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "deposit_requests" ADD CONSTRAINT "deposit_requests_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "deposit_requests" ADD CONSTRAINT "deposit_requests_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "deposit_requests" ADD CONSTRAINT "deposit_requests_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;