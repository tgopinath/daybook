# Pending migrations

Migrations in this folder are **not applied yet**. `scripts/vercel-build.mjs` runs
`prisma migrate deploy` on every Vercel build, and that only reads `prisma/migrations/`,
so anything here stays out of the live database until you move it.

Waiting:

- `20261216090000_teams_calendar_sync` — shared lists and teams (`Team`, `TeamMember`, `SharedList`,
  `SharedListMember`, `ShareInvite`, `TaskAssignment`) and two-way calendar sync (`CalendarConnection`,
  `CalendarEventLink`). New tables and foreign keys only; no existing table changes, so the app keeps
  working before it's applied (those features say they need the update).

`20261215090000_share_links` was moved to `prisma/migrations/` on 16 Dec 2026.

To apply a future one:


```bash
git mv prisma/pending-migrations/<name> prisma/migrations/
git commit -m "Apply <name> migration"
git push            # Vercel runs prisma migrate deploy during the build
```

Or, against a database you point `DATABASE_URL` / `DIRECT_URL` at, move the folder and run
`npm run db:deploy`.
