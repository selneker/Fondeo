-- Renamed from `10_email_only_waitlist`: Prisma compares the leading number as a
-- string, so `10_` sorted before `4_` and broke `migrate deploy` on a fresh database.
-- Email-only beta waitlist: keep existing contact details nullable for older entries,
-- while new public signups may provide only an email address.
ALTER TABLE "waitlist_entries"
  ALTER COLUMN "name" DROP NOT NULL,
  ALTER COLUMN "whatsapp" DROP NOT NULL;
