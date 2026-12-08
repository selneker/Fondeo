-- Scope wallet-entry idempotency per organization. A reference reused by two
-- organizations is legitimate; only a duplicate inside the same organization is a replay.
DROP INDEX "wallet_entries_refType_refId_type_key";

CREATE UNIQUE INDEX "wallet_entries_orgId_refType_refId_type_key" ON "wallet_entries"("orgId", "refType", "refId", "type");