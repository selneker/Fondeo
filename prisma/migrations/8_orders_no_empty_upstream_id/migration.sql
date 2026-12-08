-- An empty upstream order id collides with the unique (upstream, upstreamOrderId)
-- index and would block the next refund of the same upstream. Keep it NULL when
-- unknown. NOT VALID so the migration never fails on an existing bad row; new
-- writes are still enforced.
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_upstreamOrderId_not_empty"
  CHECK ("upstreamOrderId" IS NULL OR "upstreamOrderId" <> '') NOT VALID;