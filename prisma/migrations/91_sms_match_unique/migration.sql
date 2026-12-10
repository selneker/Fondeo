-- One MATCHED SMS per deposit request (review b2). requestId is NULL on every
-- non-MATCHED event, so this unique index allows many NULLs and only collides
-- when two events link the same request.
DROP INDEX "sms_deposit_events_requestId_idx";
CREATE UNIQUE INDEX "sms_deposit_events_requestId_key" ON "sms_deposit_events"("requestId");
