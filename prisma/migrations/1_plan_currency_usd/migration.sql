-- Plan currency now defaults to USD. Prices live in the seed (prisma/seed.ts).
ALTER TABLE "plans" ALTER COLUMN "currency" SET DEFAULT 'USD';
