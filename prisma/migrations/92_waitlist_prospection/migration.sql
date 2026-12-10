-- Automated prospection for the public waitlist: step counter, last send time
-- and explicit opt-out. Additive only, existing rows start at step 0.
ALTER TABLE "waitlist_entries"
  ADD COLUMN "prospectionStep" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lastProspectionAt" TIMESTAMP(3),
  ADD COLUMN "unsubscribedAt" TIMESTAMP(3);