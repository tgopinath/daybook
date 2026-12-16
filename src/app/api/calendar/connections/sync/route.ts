import { db } from "@/lib/db";
import { ApiError, route } from "@/lib/api";
import { CS_NEEDS_MIGRATION, isMissingSyncTable, syncConnection } from "@/lib/calendar-sync/engine";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MIN_GAP_MS = 20_000;

/** POST → sync every connected calendar now (the Calendar page also calls this when it opens). */
export const POST = route(async ({ user }) => {
  let conns;
  try {
    conns = await db.calendarConnection.findMany({ where: { userId: user.id } });
  } catch (err) {
    if (isMissingSyncTable(err)) throw new ApiError(503, CS_NEEDS_MIGRATION);
    throw err;
  }
  const results = [];
  for (const c of conns) {
    if (c.lastSyncedAt && Date.now() - c.lastSyncedAt.getTime() < MIN_GAP_MS) {
      results.push({ id: c.id, provider: c.provider, ok: true, skipped: true });
      continue;
    }
    results.push({ id: c.id, provider: c.provider, ...(await syncConnection(c)) });
  }
  return { results };
});
