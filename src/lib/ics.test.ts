import { describe, expect, it } from "vitest";
import { buildIcs, foldLine, parseDuration, parseIcs, parseRrule } from "./ics";

const tz = "Asia/Kolkata";

describe("buildIcs", () => {
  it("writes timed, all-day and repeating events", () => {
    const ics = buildIcs(
      [
        { id: "a1", title: "Team call, weekly; notes", start: new Date("2026-12-15T04:30:00Z"), end: new Date("2026-12-15T05:00:00Z"), allDay: false, recurrence: "WEEKLY" },
        // All-day 16 Dec in Kolkata: stored as local midnights.
        { id: "b2", title: "Amma's birthday", description: "Line one\nLine two", start: new Date("2026-12-15T18:30:00Z"), end: new Date("2026-12-16T18:30:00Z"), allDay: true, recurrence: "YEARLY" },
      ],
      { tz, now: new Date("2026-12-01T00:00:00Z") },
    );
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART:20261215T043000Z");
    expect(ics).toContain("SUMMARY:Team call\\, weekly\\; notes");
    expect(ics).toContain("RRULE:FREQ=WEEKLY");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261216");
    expect(ics).toContain("DTEND;VALUE=DATE:20261217");
    expect(ics).toContain("DESCRIPTION:Line one\\nLine two");
    expect(ics).toContain("UID:a1@mydiary");
  });

  it("round-trips through parseIcs", () => {
    const src = [
      { id: "x", title: "Dentist", location: "MG Road", start: new Date("2026-12-20T05:00:00Z"), end: new Date("2026-12-20T06:00:00Z"), allDay: false, recurrence: "NONE" },
      { id: "y", title: "Holiday", start: new Date("2026-12-24T18:30:00Z"), end: new Date("2026-12-26T18:30:00Z"), allDay: true, recurrence: "NONE" },
    ];
    const { events } = parseIcs(buildIcs(src, { tz }), tz);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ title: "Dentist", location: "MG Road", allDay: false, recurrence: "NONE" });
    expect(events[0]!.start.toISOString()).toBe("2026-12-20T05:00:00.000Z");
    expect(events[1]!.allDay).toBe(true);
    expect(events[1]!.start.toISOString()).toBe(src[1]!.start.toISOString());
    expect(events[1]!.end.toISOString()).toBe(src[1]!.end.toISOString());
  });
});

describe("foldLine", () => {
  it("folds long lines without splitting characters", () => {
    const line = "SUMMARY:" + "இன்று ".repeat(30);
    const folded = foldLine(line);
    for (const part of folded.split("\r\n")) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe(line);
  });
});

describe("parseIcs", () => {
  it("handles TZID, folded lines, durations, alarms and cancelled events", () => {
    const text = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:1",
      'DTSTART;TZID="Europe/London":20260701T090000',
      "DURATION:PT1H30M",
      "SUMMARY:A long",
      "  title",
      "BEGIN:VALARM",
      "DESCRIPTION:Alarm text",
      "END:VALARM",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "DTSTART:20260702T090000Z",
      "STATUS:CANCELLED",
      "SUMMARY:Gone",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "DTSTART:20260703T100000",
      "SUMMARY:Floating",
      "RRULE:FREQ=WEEKLY;COUNT=4",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const { events, skipped } = parseIcs(text, tz);
    expect(skipped).toBe(1);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ title: "A long title", description: null });
    expect(events[0]!.start.toISOString()).toBe("2026-07-01T08:00:00.000Z"); // BST
    expect(events[0]!.end.toISOString()).toBe("2026-07-01T09:30:00.000Z");
    expect(events[1]!.start.toISOString()).toBe("2026-07-03T04:30:00.000Z"); // floating → Kolkata
    expect(events[1]).toMatchObject({ recurrence: "NONE", simplified: true });
  });

  it("gives all-day events without DTEND one day", () => {
    const { events } = parseIcs("BEGIN:VEVENT\nDTSTART;VALUE=DATE:20261231\nSUMMARY:NYE\nEND:VEVENT", "UTC");
    expect(events[0]!.allDay).toBe(true);
    expect(events[0]!.end.getTime() - events[0]!.start.getTime()).toBe(86400000);
  });
});

describe("helpers", () => {
  it("parses durations", () => {
    expect(parseDuration("P1D")).toBe(86400000);
    expect(parseDuration("PT45M")).toBe(2700000);
    expect(parseDuration("P1W")).toBe(7 * 86400000);
    expect(parseDuration("nope")).toBeNull();
  });
  it("maps simple RRULEs and flags the rest", () => {
    expect(parseRrule("FREQ=MONTHLY")).toEqual({ recurrence: "MONTHLY", simplified: false });
    expect(parseRrule("FREQ=WEEKLY;BYDAY=MO")).toEqual({ recurrence: "WEEKLY", simplified: false });
    expect(parseRrule("FREQ=WEEKLY;BYDAY=MO,WE")).toEqual({ recurrence: "NONE", simplified: true });
    expect(parseRrule("FREQ=DAILY;INTERVAL=2")).toEqual({ recurrence: "NONE", simplified: true });
  });
});
