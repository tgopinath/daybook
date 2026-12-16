import { db } from "@/lib/db";
import { notFound, route } from "@/lib/api";
import { isMissingSyncTable, CS_NEEDS_MIGRATION } from "@/lib/calendar-sync/engine";
import { ApiError } from "@/lib/api";

export const dynamic = "force-dynamic";

/** DELETE → disconnect. Events already copied stay on both sides; they just stop syncing. */
export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  try {
    const r = await db.calendarConnection.deleteMany({ where: { id: params.id, userId: user.id } });
    if (!r.count) throw notFound("Connection");
    return { ok: true };
  } catch (err) {
    if (isMissingSyncTable(err)) throw new ApiError(503, CS_NEEDS_MIGRATION);
    throw err;
  }
});
