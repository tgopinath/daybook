import { z } from "zod";
import { db } from "@/lib/db";
import { ApiError, body, route } from "@/lib/api";
import { clampBreak, clampFocus } from "@/lib/focus-math";
import { endSession, focusInclude, serializeFocus, settleExpired } from "@/lib/focus";

export const dynamic = "force-dynamic";

/** GET /api/focus → { active } — the running focus session or break, if any. */
export const GET = route(async ({ user }) => {
  // Sessions whose time ran out while no timer was open are logged now (demo mode has no dispatcher).
  await settleExpired(user.id);
  const active = await db.focusSession.findFirst({ where: { userId: user.id, status: "RUNNING" }, include: focusInclude, orderBy: { startedAt: "desc" } });
  return { active: active ? serializeFocus(active) : null };
});

const startSchema = z.object({
  taskId: z.string().min(1).max(64).nullable().optional(),
  kind: z.enum(["focus", "break"]).default("focus"),
  minutes: z.number().finite(),
  breakMinutes: z.number().finite().optional(),
});

/**
 * POST /api/focus { taskId?, kind, minutes, breakMinutes? } → { active }.
 * Starting a new session ends the running one first (its focused minutes are kept).
 */
export const POST = route(async ({ req, user }) => {
  const input = await body(req, startSchema);
  const kind = input.kind ?? "focus";
  if (input.taskId) {
    const t = await db.task.findFirst({ where: { id: input.taskId, userId: user.id, deletedAt: null }, select: { id: true } });
    if (!t) throw new ApiError(400, "Task not found");
  }
  const now = new Date();
  const running = await db.focusSession.findMany({ where: { userId: user.id, status: "RUNNING" } });
  for (const s of running) await endSession(s, s.endsAt <= now ? "finish" : "stop", now);

  const minutes = kind === "focus" ? clampFocus(input.minutes) : clampBreak(input.minutes);
  const created = await db.focusSession.create({
    data: {
      userId: user.id,
      taskId: input.taskId ?? null,
      kind,
      plannedMinutes: minutes,
      breakMinutes: clampBreak(input.breakMinutes ?? 5),
      startedAt: now,
      endsAt: new Date(now.getTime() + minutes * 60_000),
    },
    include: focusInclude,
  });
  return { active: serializeFocus(created) };
});
