import { route, tzOf } from "@/lib/api";
import { calendarIcs, icsResponse, userTz } from "@/lib/calendar-ics";

export const dynamic = "force-dynamic";

/** GET /api/calendar/export → all calendar events as a downloadable .ics file. */
export const GET = route(async ({ req, user }) => {
  const tz = await userTz(user.id, tzOf(req));
  return icsResponse(await calendarIcs(user.id, tz, req.nextUrl.hostname), { download: true });
});
