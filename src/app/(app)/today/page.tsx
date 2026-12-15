"use client";
import Link from "next/link";
import { useMemo } from "react";
import { ArrowUpRight, CalendarDays, CheckCircle2, Mic, Plus, Timer, Zap } from "lucide-react";
import { Card, Skeleton } from "@/components/ui/misc";
import { TaskRow } from "@/components/tasks/task-row";
import { openTaskDialog } from "@/components/tasks/task-dialog";
import { isDone, type TaskList } from "@/components/tasks/types";
import { openFocus, useFocus } from "@/components/focus/focus-timer";
import { openQuickCapture, openVoiceCapture } from "@/lib/ui-store";
import { useApi } from "@/lib/client";
import { useTz } from "@/lib/use-me";
import { dayKey, dayRange } from "@/lib/time";

type Occurrence = { id: string; title: string; allDay: boolean; location: string | null; occurrenceStart: string; occurrenceEnd: string; occurrenceKey: string };

/**
 * Today: a compact, pinnable view (home-screen shortcut, small window or tablet stand).
 * Due tasks you can tick off, today's events, and one-tap capture, voice and focus.
 */
export default function TodayPage() {
  const tz = useTz();
  const [from, to] = useMemo(() => dayRange(new Date(), tz), [tz]);
  const key = dayKey(from, tz);
  const tasks = useApi<TaskList>("/api/tasks?view=today", { refreshInterval: 120_000 });
  const overdue = useApi<TaskList>("/api/tasks?view=overdue&limit=1");
  const events = useApi<{ items: Occurrence[] }>(`/api/events?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`, { refreshInterval: 300_000 });
  const { data: focus } = useFocus();

  const items = tasks.data?.items ?? [];
  const open = items.filter((t) => !isDone(t));
  const done = items.filter(isDone);
  const overdueCount = overdue.data?.counts?.overdue ?? 0;
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz });
  const dateLabel = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: tz }).format(from);

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-medium tracking-wide text-fg-3 uppercase">Today</p>
          <h1 className="font-display text-[22px] font-semibold tracking-tight">{dateLabel}</h1>
        </div>
        <Link href="/my-space" className="mt-1 inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[13px] font-medium text-fg-2 hover:bg-surface-2 hover:text-fg">
          My Diary <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </header>

      <div className="grid grid-cols-3 gap-2">
        <QuickButton icon={Zap} label="Capture" onClick={() => openQuickCapture()} />
        <QuickButton icon={Mic} label="Speak" onClick={() => openVoiceCapture()} />
        <QuickButton icon={Timer} label={focus?.active ? "Focusing" : "Focus"} onClick={() => openFocus()} active={!!focus?.active} />
      </div>

      <Card className="p-3">
        <div className="mb-1 flex items-center justify-between px-1">
          <h2 className="text-[15px] font-semibold">
            Tasks <span className="text-[12px] font-normal text-fg-3 tabular-nums">{tasks.data ? `${done.length}/${items.length}` : ""}</span>
          </h2>
          <button type="button" onClick={() => openTaskDialog({ dueDate: key })} aria-label="New task for today" className="grid h-8 w-8 place-items-center rounded-lg text-fg-2 hover:bg-surface-2 hover:text-fg">
            <Plus className="h-4 w-4" />
          </button>
        </div>
        {tasks.isLoading && !tasks.data ? (
          <div className="flex flex-col gap-2 p-1">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-4/5" />
          </div>
        ) : tasks.error && !tasks.data ? (
          <p className="px-1 py-3 text-[13px] text-danger">Couldn&apos;t load tasks. Pull down or reopen to try again.</p>
        ) : items.length === 0 ? (
          <p className="flex items-center gap-2 px-1 py-3 text-[13.5px] text-fg-2">
            <CheckCircle2 className="h-4 w-4 text-success" /> Nothing due today.
          </p>
        ) : (
          <ul className="flex flex-col">
            {[...open, ...done].map((t) => (
              <li key={t.id}>
                <TaskRow task={t} compact hideDue />
              </li>
            ))}
          </ul>
        )}
        {overdueCount > 0 && (
          <Link href="/tasks?view=overdue" className="mt-1 block px-1 text-[12.5px] font-medium text-danger hover:underline">
            {overdueCount} overdue
          </Link>
        )}
      </Card>

      <Card className="p-3">
        <h2 className="mb-1 px-1 text-[15px] font-semibold">Calendar</h2>
        {events.isLoading && !events.data ? (
          <Skeleton className="m-1 h-9 w-full" />
        ) : !events.data?.items.length ? (
          <p className="flex items-center gap-2 px-1 py-3 text-[13.5px] text-fg-2">
            <CalendarDays className="h-4 w-4 text-fg-3" /> No events today.
          </p>
        ) : (
          <ul className="flex flex-col">
            {events.data.items.map((e) => (
              <li key={e.occurrenceKey} className="flex gap-3 rounded-[10px] px-1 py-2">
                <span className="w-[86px] shrink-0 pt-px text-[12.5px] text-fg-3 tabular-nums">
                  {e.allDay ? "All day" : `${time.format(new Date(e.occurrenceStart))}–${time.format(new Date(e.occurrenceEnd))}`}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px]">{e.title}</span>
                  {e.location && <span className="block truncate text-[12px] text-fg-3">{e.location}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <p className="px-1 text-center text-[12px] text-fg-3">Tip: add this page to your home screen for a one-tap Today view.</p>
    </div>
  );
}

function QuickButton({ icon: Icon, label, onClick, active }: { icon: typeof Zap; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-16 flex-col items-center justify-center gap-1 rounded-[14px] border text-[12.5px] font-medium transition-colors active:scale-[.98] ${
        active ? "border-primary/40 bg-primary-soft text-primary" : "border-line bg-surface text-fg-2 shadow-card hover:text-fg"
      }`}
    >
      <Icon className="h-5 w-5" />
      {label}
    </button>
  );
}
