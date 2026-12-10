import { describe, expect, it } from "vitest";
import { clampBreak, clampFocus, focusByDay, focusedMinutes, formatClock, formatMinutes, progressOf, remainingMs } from "./focus-math";

describe("focus timer math", () => {
  const start = new Date("2026-11-17T04:30:00Z");
  const end = new Date(start.getTime() + 25 * 60_000);

  it("derives the remaining time from the stored end time", () => {
    expect(remainingMs(end, start)).toBe(25 * 60_000);
    expect(remainingMs(end.toISOString(), end.getTime() + 5_000)).toBe(0);
    // After a "reload" 10 minutes later the same end time gives 15 minutes left.
    expect(remainingMs(end, new Date(start.getTime() + 10 * 60_000))).toBe(15 * 60_000);
  });

  it("formats the clock", () => {
    expect(formatClock(25 * 60_000)).toBe("25:00");
    expect(formatClock(59_001)).toBe("1:00");
    expect(formatClock(1_000)).toBe("0:01");
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(90 * 60_000)).toBe("1:30:00");
  });

  it("progress goes 0 → 1", () => {
    expect(progressOf(start, end, start.getTime())).toBe(0);
    expect(progressOf(start, end, start.getTime() + 12.5 * 60_000)).toBeCloseTo(0.5);
    expect(progressOf(start, end, end.getTime() + 1)).toBe(1);
  });

  it("logs the planned length when finished, whole minutes worked when stopped early", () => {
    const s = { startedAt: start, endsAt: end, plannedMinutes: 25 };
    expect(focusedMinutes(s, end)).toBe(25);
    expect(focusedMinutes(s, new Date(end.getTime() + 3600_000))).toBe(25);
    expect(focusedMinutes(s, new Date(start.getTime() + 10.9 * 60_000))).toBe(10);
    expect(focusedMinutes(s, new Date(start.getTime() + 30_000))).toBe(0);
  });

  it("clamps adjustable lengths", () => {
    expect(clampFocus(25)).toBe(25);
    expect(clampFocus(1)).toBe(5);
    expect(clampFocus(500)).toBe(120);
    expect(clampFocus(Number.NaN)).toBe(5);
    expect(clampBreak(0)).toBe(1);
    expect(clampBreak(45)).toBe(30);
  });

  it("formats minutes", () => {
    expect(formatMinutes(25)).toBe("25m");
    expect(formatMinutes(60)).toBe("1h");
    expect(formatMinutes(75)).toBe("1h 15m");
  });

  it("sums focus per day in the user's timezone for the last 7 days", () => {
    const now = new Date("2026-11-17T10:00:00Z"); // Tue 15:30 IST
    const days = focusByDay(
      [
        { startedAt: new Date("2026-11-17T04:00:00Z"), minutes: 25 },
        { startedAt: new Date("2026-11-17T05:00:00Z"), minutes: 50 },
        { startedAt: new Date("2026-11-16T19:00:00Z"), minutes: 25 }, // 00:30 IST on the 17th
        { startedAt: new Date("2026-11-11T08:00:00Z"), minutes: 15 }, // first day of the window
        { startedAt: new Date("2026-11-01T08:00:00Z"), minutes: 99 }, // outside
      ],
      now,
      "Asia/Kolkata",
    );
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual({ date: "2026-11-11", minutes: 15 });
    expect(days[6]).toEqual({ date: "2026-11-17", minutes: 100 });
    expect(days.reduce((n, d) => n + d.minutes, 0)).toBe(115);
  });
});
