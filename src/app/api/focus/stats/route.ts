import { db } from "@/lib/db";
import { query, route, tzOf } from "@/lib/api";
import { addDaysKey, dayKey, zonedToUtc } from "@/lib/time";
import { focusByDay } from "@/lib/focus-math";
import { settleExpired } from "@/lib/focus";

export const dynamic = "force-dynamic";

/** GET /api/focus/stats?days=7 → focused minutes per day (user's timezone), total, sessions and top tasks. */
export const GET = route(async ({ req, user }) => {
  const tz = tzOf(req);
  const days = Math.min(Math.max(Number(query(req).get("days")) || 7, 1), 31);
  await settleExpired(user.id);
  const now = new Date();
  const from = zonedToUtc(addDaysKey(dayKey(now, tz), -(days - 1)), "00:00", tz);
  const rows = await db.focusSession.findMany({
    where: { userId: user.id, kind: "focus", status: "COMPLETED", startedAt: { gte: from }, minutes: { gt: 0 } },
    select: { startedAt: true, minutes: true, taskId: true, task: { select: { title: true } } },
  });
  const byTask = new Map<string, { taskId: string; title: string; minutes: number }>();
  for (const r of rows) {
    if (!r.taskId) continue;
    const cur = byTask.get(r.taskId) ?? { taskId: r.taskId, title: r.task?.title ?? "Task", minutes: 0 };
    cur.minutes += r.minutes;
    byTask.set(r.taskId, cur);
  }
  const perDay = focusByDay(rows, now, tz, days);
  return {
    days: perDay,
    total: perDay.reduce((n, d) => n + d.minutes, 0),
    sessions: rows.length,
    topTasks: [...byTask.values()].sort((a, b) => b.minutes - a.minutes).slice(0, 5),
  };
});
