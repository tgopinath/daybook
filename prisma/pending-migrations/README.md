# Pending migrations

Migrations in this folder are **not applied yet**. `scripts/vercel-build.mjs` runs
`prisma migrate deploy` on every Vercel build, and that only reads `prisma/migrations/`,
so anything here stays out of the live database until you move it.

| Migration | Adds | Needed for |
| --- | --- | --- |
| `20261215090000_share_links` | `ShareLink` table | Calendar subscribe link (ICS feed) and read-only list share links |

Until it's applied, the app works as before: the subscribe link and list sharing show
"Needs a database update" and everything else (ICS download and import, focus timer,
voice capture, place reminders, the Today view) works without it.

To apply:

```bash
git mv prisma/pending-migrations/20261215090000_share_links prisma/migrations/
git commit -m "Apply share links migration"
git push            # Vercel runs prisma migrate deploy during the build
```

Or, against a database you point `DATABASE_URL` / `DIRECT_URL` at, move the folder and run
`npm run db:deploy`.
