-- SMS deposit ingest (phase 1): one row per SMS received from the dedicated phone.
-- `externalId` is the operator transaction id when parsed, else the body SHA-256, so a
-- replayed SMS is stored once. `requestId` links the single deposit request the SMS
-- matched; phase 1 never credits automatically, an admin still approves.
CREATE TYPE "SmsDepositEventStatus" AS ENUM ('MATCHED', 'REVIEW', 'UNKNOWN', 'IGNORED');

CREATE TABLE "sms_deposit_events" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'sms-gateway',
    "externalId" TEXT NOT NULL,
    "bodyHash" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "operator" "MobileOperator",
    "status" "SmsDepositEventStatus" NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "payerNumber" TEXT,
    "amount" DECIMAL(18,6),
    "transactionRef" TEXT,
    "requestId" TEXT,
    "matchReason" TEXT,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sms_deposit_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sms_deposit_events_provider_externalId_key" ON "sms_deposit_events"("provider", "externalId");
CREATE INDEX "sms_deposit_events_status_createdAt_idx" ON "sms_deposit_events"("status", "createdAt");
CREATE INDEX "sms_deposit_events_requestId_idx" ON "sms_deposit_events"("requestId");
CREATE INDEX "sms_deposit_events_operator_payerNumber_idx" ON "sms_deposit_events"("operator", "payerNumber");

ALTER TABLE "sms_deposit_events" ADD CONSTRAINT "sms_deposit_events_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "deposit_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
