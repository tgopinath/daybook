import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { loadEventsInRange } from "../../events/_lib";
import { userTz } from "@/lib/calendar-ics";
import { dayKey, dayRange } from "@/lib/time";

export const dynamic = "force-dynamic";

const MAX_TASKS = 6;
const MAX_EVENTS = 3;

/**
 * Data for the "Today" home-screen widget (Windows 11 Widgets board, via the manifest's `widgets` entry;
 * the service worker fills public/widgets/today-template.json with it). Signed-out devices get a prompt.
 */
export const GET = route(
  async ({ user }) => {
    const headers = { "cache-control": "private, no-store" };
    if (!user) return Response.json({ heading: "My Diary", summary: "Open My Diary and sign in to see today here.", tasks: [], events: [] }, { headers });
    const tz = await userTz(user.id);
    const [from, to] = dayRange(new Date(), tz);
    const today = dayKey(from, tz);
    const tasks = await db.task.findMany({
      where: { userId: user.id, deletedAt: null, archivedAt: null, completedAt: null, dueDate: { lt: to } },
      orderBy: [{ dueDate: "asc" }, { startTime: "asc" }, { sortOrder: "asc" }],
      select: { title: true, dueDate: true, startTime: true, priority: true },
      take: 50,
    });
    const events = (await loadEventsInRange(user.id, from, to)) as { title: string; allDay: boolean; occurrenceStart: string | Date }[];
    const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz });
    const overdue = tasks.filter((t) => t.dueDate && dayKey(t.dueDate, tz) < today).length;
    const dateLabel = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: tz }).format(from);
    return Response.json(
      {
        heading: dateLabel,
        summary: tasks.length ? `${tasks.length} to do${overdue ? `, ${overdue} overdue` : ""}` : "Nothing due today",
        tasks: tasks.slice(0, MAX_TASKS).map((t) => ({
          mark: t.priority === "HIGH" ? "!" : "○",
          title: t.title,
          when: t.dueDate && dayKey(t.dueDate, tz) < today ? "Overdue" : (t.startTime ?? ""),
        })),
        events: events.slice(0, MAX_EVENTS).map((e) => ({ title: e.title, time: e.allDay ? "All day" : time.format(new Date(e.occurrenceStart)) })),
      },
      { headers },
    );
  },
  { auth: false },
);
