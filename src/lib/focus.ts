import "server-only";
import type { FocusSession } from "@prisma/client";
import { db } from "./db";
import { notify } from "./notify";
import { focusedMinutes, formatMinutes } from "./focus-math";

export const focusInclude = { task: { select: { id: true, title: true, focusMinutes: true } } } as const;

export function serializeFocus(s: FocusSession & { task?: { id: string; title: string; focusMinutes: number } | null }) {
  return {
    id: s.id,
    kind: s.kind as "focus" | "break",
    taskId: s.taskId,
    task: s.task ?? null,
    plannedMinutes: s.plannedMinutes,
    breakMinutes: s.breakMinutes,
    startedAt: s.startedAt.toISOString(),
    endsAt: s.endsAt.toISOString(),
    endedAt: s.endedAt?.toISOString() ?? null,
    minutes: s.minutes,
    status: s.status,
  };
}
export type SerializedFocus = ReturnType<typeof serializeFocus>;

/**
 * Ends a running session and logs its focused minutes on the task. The update
 * is conditional on status = RUNNING, so the timer UI and the dispatcher can
 * race safely: only one of them logs the minutes. Returns null when someone
 * else already ended it.
 */
export async function endSession(s: FocusSession, how: "finish" | "stop" | "cancel", now = new Date()) {
  const endedAt = how === "finish" ? (now < s.endsAt ? now : s.endsAt) : now;
  const minutes = how === "cancel" || s.kind !== "focus" ? 0 : focusedMinutes(s, how === "finish" ? s.endsAt : endedAt);
  const status = how === "cancel" ? "CANCELLED" : "COMPLETED";
  const claim = await db.focusSession.updateMany({
    where: { id: s.id, status: "RUNNING" },
    data: { status, endedAt, minutes },
  });
  if (claim.count !== 1) return null;
  if (minutes > 0 && s.taskId) {
    await db.task.updateMany({ where: { id: s.taskId, userId: s.userId }, data: { focusMinutes: { increment: minutes } } });
  }
  return { ...s, status, endedAt, minutes } as FocusSession;
}

/** Finishes this user's sessions whose end time has passed (e.g. the tab was closed). */
export async function settleExpired(userId: string, now = new Date()) {
  const due = await db.focusSession.findMany({ where: { userId, status: "RUNNING", endsAt: { lte: now } } });
  for (const s of due) await endSession(s, "finish", now);
  return due.length;
}

/**
 * Dispatcher step: completes sessions whose time is up and sends one
 * notification each (in-app + Web Push where the person allowed it). Never
 * WhatsApp — notify() only sends that for reminders.
 */
export async function dispatchFocus(now: Date) {
  const due = await db.focusSession.findMany({
    where: { status: "RUNNING", endsAt: { lte: now } },
    include: { task: { select: { title: true } } },
    take: 500,
  });
  let n = 0;
  for (const s of due) {
    const ended = await endSession(s, "finish", now);
    if (!ended) continue; // the open timer got there first and showed its own alert
    n++;
    await notifyFocusEnded(s.userId, ended, s.task?.title ?? null);
  }
  return n;
}

export async function notifyFocusEnded(userId: string, s: FocusSession, taskTitle: string | null) {
  const claim = await db.focusSession.updateMany({ where: { id: s.id, notified: false }, data: { notified: true } });
  if (claim.count !== 1) return;
  const focus = s.kind === "focus";
  await notify(userId, {
    type: "SYSTEM",
    title: focus ? "Focus session done" : "Break's over",
    body: focus
      ? `${formatMinutes(s.minutes)} focused${taskTitle ? ` on ${taskTitle}` : ""}. Time for a ${s.breakMinutes}-minute break.`
      : `Ready for the next focus session${taskTitle ? ` on ${taskTitle}` : ""}?`,
    link: "/tasks",
    sourceId: s.id,
  });
}
