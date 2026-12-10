import { z } from "zod";
import { db } from "@/lib/db";
import { body, notFound, route } from "@/lib/api";
import { endSession, focusInclude, serializeFocus } from "@/lib/focus";

const schema = z.object({ action: z.enum(["finish", "stop", "cancel"]) });

/**
 * PATCH /api/focus/:id { action }
 *   finish — the timer reached zero (logs the planned minutes)
 *   stop   — ended early (logs the whole minutes worked)
 *   cancel — discard (logs nothing)
 * Idempotent: ending an already-ended session just returns it.
 */
export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
  const { action } = await body(req, schema);
  const s = await db.focusSession.findFirst({ where: { id: params.id, userId: user.id } });
  if (!s) throw notFound("Focus session");
  const now = new Date();
  // "finish" before the end time (clock skew of a few seconds aside) counts as stopping early.
  const how = action === "finish" && now.getTime() < s.endsAt.getTime() - 5_000 ? "stop" : action;
  const ended = s.status === "RUNNING" ? await endSession(s, how, now) : null;
  // The open timer shows its own alert, so the dispatcher must not notify again.
  if (ended) await db.focusSession.update({ where: { id: s.id }, data: { notified: true } });
  const fresh = await db.focusSession.findFirstOrThrow({ where: { id: s.id }, include: focusInclude });
  return { session: serializeFocus(fresh), logged: ended ? ended.minutes : 0 };
});
