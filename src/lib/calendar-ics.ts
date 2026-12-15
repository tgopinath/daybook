import "server-only";
import { db } from "./db";
import { buildIcs } from "./ics";
import { isValidTz } from "./time";

const MAX_EVENTS = 3000;

/** The person's timezone from settings (feeds have no browser to ask). */
export async function userTz(userId: string, fallback = "UTC") {
  const s = await db.userSettings.findUnique({ where: { userId }, select: { timezone: true } });
  const tz = s?.timezone;
  return tz && tz !== "UTC" && isValidTz(tz) ? tz : fallback;
}

/** Every live calendar event as an iCalendar file. Repeating events carry an RRULE, so nothing is expanded. */
export async function calendarIcs(userId: string, tz: string, host?: string) {
  const events = await db.calendarEvent.findMany({
    where: { userId, deletedAt: null },
    select: { id: true, title: true, description: true, location: true, start: true, end: true, allDay: true, recurrence: true, updatedAt: true },
    orderBy: { start: "asc" },
    take: MAX_EVENTS,
  });
  return buildIcs(events, { tz, name: "My Diary", host });
}

export function icsResponse(body: string, opts: { download?: boolean } = {}) {
  return new Response(body, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex",
      ...(opts.download ? { "content-disposition": 'attachment; filename="my-diary-calendar.ics"' } : {}),
    },
  });
}
