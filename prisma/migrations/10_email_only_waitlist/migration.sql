-- Email-only beta waitlist: keep existing contact details nullable for older entries,
-- while new public signups may provide only an email address.
ALTER TABLE "waitlist_entries"
  ALTER COLUMN "name" DROP NOT NULL,
  ALTER COLUMN "whatsapp" DROP NOT NULL;
