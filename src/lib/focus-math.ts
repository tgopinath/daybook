// Pomodoro / focus timer math. Pure, shared by the timer UI, the API and the
// dispatcher. A running session is just { startedAt, endsAt }: the remaining
// time is always derived from the clock, so it survives reloads, background
// tabs and closed apps.

import { addDaysKey, dayKey } from "./time";

export const FOCUS_DEFAULT = { focus: 25, break: 5 };
export const FOCUS_LIMITS = { focus: { min: 5, max: 120 }, break: { min: 1, max: 30 } };
export const FOCUS_PRESETS = [
  { focus: 25, break: 5, label: "25 / 5" },
  { focus: 50, break: 10, label: "50 / 10" },
  { focus: 15, break: 3, label: "15 / 3" },
];

export const clampFocus = (n: number) => clamp(Math.round(n), FOCUS_LIMITS.focus.min, FOCUS_LIMITS.focus.max);
export const clampBreak = (n: number) => clamp(Math.round(n), FOCUS_LIMITS.break.min, FOCUS_LIMITS.break.max);
function clamp(n: number, lo: number, hi: number) {
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo;
}

/** Milliseconds left until `endsAt` (never negative). */
export function remainingMs(endsAt: Date | string, now: Date | number = Date.now()): number {
  const end = typeof endsAt === "string" ? Date.parse(endsAt) : endsAt.getTime();
  const t = typeof now === "number" ? now : now.getTime();
  return Math.max(0, end - t);
}

/** "24:59", "1:05:00" for long sessions. Rounds up so 0:00 shows only at the end. */
export function formatClock(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Fraction of the session done, 0..1. */
export function progressOf(startedAt: Date | string, endsAt: Date | string, now: number = Date.now()): number {
  const s = typeof startedAt === "string" ? Date.parse(startedAt) : startedAt.getTime();
  const e = typeof endsAt === "string" ? Date.parse(endsAt) : endsAt.getTime();
  if (e <= s) return 1;
  return Math.min(1, Math.max(0, (now - s) / (e - s)));
}

/**
 * Focused minutes to log for a focus session that ended at `endedAt`.
 * Finished on time → the planned length; stopped early → whole minutes worked.
 */
export function focusedMinutes(s: { startedAt: Date; endsAt: Date; plannedMinutes: number }, endedAt: Date): number {
  if (endedAt.getTime() >= s.endsAt.getTime()) return s.plannedMinutes;
  const worked = Math.floor((endedAt.getTime() - s.startedAt.getTime()) / 60000);
  return Math.max(0, Math.min(s.plannedMinutes, worked));
}

/** "1h 15m", "25m", "0m". */
export function formatMinutes(min: number): string {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r}m`;
  return r ? `${h}h ${r}m` : `${h}h`;
}

/**
 * Focus minutes per day for the `days` days ending today (oldest first), in
 * the user's timezone. A session counts on the day it started.
 */
export function focusByDay(sessions: { startedAt: Date; minutes: number }[], now: Date, tz: string, days = 7): { date: string; minutes: number }[] {
  const today = dayKey(now, tz);
  const keys = Array.from({ length: days }, (_, i) => addDaysKey(today, i - (days - 1)));
  const totals = new Map(keys.map((k) => [k, 0]));
  for (const s of sessions) {
    const k = dayKey(s.startedAt, tz);
    if (totals.has(k)) totals.set(k, totals.get(k)! + s.minutes);
  }
  return keys.map((date) => ({ date, minutes: totals.get(date)! }));
}
