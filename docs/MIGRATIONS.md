# Database migrations

`prisma/migrations/0_init` is the single source of truth for a fresh database. It creates the full
schema (19 tables, 14 enums); it is generated from `prisma/schema.prisma` and must not be edited by hand.

## Fresh database (normal path)

```bash
export DATABASE_URL='postgresql://user:pass@host:5432/fondeo'
npm run prisma:deploy      # prisma migrate deploy
```

`migrate deploy` only applies committed migrations; it never generates one and never resets data.

## Database already created with `prisma db push`

Only for a local or disposable database whose schema was pushed before the migration existed. Mark the
migration as applied once, then use `migrate deploy` from then on:

```bash
npx prisma migrate resolve --applied 0_init
npm run prisma:deploy
```

Never run this on a database that does not already contain the full schema: the migration would be
skipped and the tables would stay missing.

## Drift check

Verify that the migrations and the schema still agree (no schema change was committed without its
migration):

```bash
npx prisma migrate diff \
  --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "$SHADOW_DATABASE_URL" \
  --exit-code
```

`No difference detected.` and exit code 0 mean the schema is fully described by the migrations.

## Production

Run `npm run prisma:deploy` before starting the API, as part of the release step described in
`docs/DEPLOYMENT.md`. It is idempotent: already-applied migrations are skipped.
