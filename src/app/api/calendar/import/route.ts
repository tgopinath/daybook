import { z } from "zod";
import { db } from "@/lib/db";
import { body, route, tzOf } from "@/lib/api";
import { parseIcs } from "@/lib/ics";

const MAX_EVENTS = 1000;

const schema = z.object({
  ics: z.string().min(1, "is empty").max(2_000_000, "is too big (2 MB at most)"),
  /** Preview only: count what would be imported without saving. */
  dryRun: z.boolean().optional(),
});

/**
 * POST /api/calendar/import { ics } → adds the file's events to the calendar.
 * Events already here with the same title, start and end are skipped, so importing
 * the same file twice is safe. Times in the file keep their own timezone; floating
 * times use the person's.
 */
export const POST = route(async ({ req, user }) => {
  const input = await body(req, schema);
  const tz = tzOf(req);
  const { events, skipped } = parseIcs(input.ics, tz, MAX_EVENTS);

  const existing = events.length
    ? await db.calendarEvent.findMany({
        where: {
          userId: user.id,
          deletedAt: null,
          start: { gte: new Date(Math.min(...events.map((e) => e.start.getTime()))), lte: new Date(Math.max(...events.map((e) => e.start.getTime()))) },
        },
        select: { title: true, start: true, end: true },
      })
    : [];
  const key = (e: { title: string; start: Date; end: Date }) => `${e.title}|${e.start.getTime()}|${e.end.getTime()}`;
  const seen = new Set(existing.map(key));
  const fresh = events.filter((e) => {
    const k = key(e);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const duplicates = events.length - fresh.length;
  const simplified = fresh.filter((e) => e.simplified).length;

  if (!input.dryRun && fresh.length) {
    await db.calendarEvent.createMany({
      data: fresh.map((e) => ({
        userId: user.id,
        title: e.title,
        description: e.description,
        location: e.location,
        start: e.start,
        end: e.end,
        allDay: e.allDay,
        recurrence: e.recurrence,
      })),
    });
  }
  return { imported: input.dryRun ? 0 : fresh.length, found: events.length, duplicates, skipped, simplified };
});
