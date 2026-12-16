# Pending migrations

Migrations in this folder are **not applied yet**. `scripts/vercel-build.mjs` runs
`prisma migrate deploy` on every Vercel build, and that only reads `prisma/migrations/`,
so anything here stays out of the live database until you move it.

None right now. `20261215090000_share_links` was moved to `prisma/migrations/` on 16 Dec 2026.

To apply a future one:


```bash
git mv prisma/pending-migrations/<name> prisma/migrations/
git commit -m "Apply <name> migration"
git push            # Vercel runs prisma migrate deploy during the build
```

Or, against a database you point `DATABASE_URL` / `DIRECT_URL` at, move the folder and run
`npm run db:deploy`.
