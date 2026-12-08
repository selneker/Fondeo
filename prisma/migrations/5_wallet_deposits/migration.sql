-- CreateTable
CREATE TABLE "wallet_deposits" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "originalAmount" DECIMAL(18,6) NOT NULL,
    "originalCurrency" TEXT NOT NULL,
    "rate" DECIMAL(18,6) NOT NULL,
    "amountUsd" DECIMAL(18,6) NOT NULL,
    "actorUserId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_deposits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "wallet_deposits_orgId_reference_key" ON "wallet_deposits"("orgId", "reference");

-- CreateIndex
CREATE INDEX "wallet_deposits_orgId_createdAt_idx" ON "wallet_deposits"("orgId", "createdAt");

-- AddForeignKey
ALTER TABLE "wallet_deposits" ADD CONSTRAINT "wallet_deposits_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_deposits" ADD CONSTRAINT "wallet_deposits_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
