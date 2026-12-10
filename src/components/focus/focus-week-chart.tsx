"use client";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Timer } from "lucide-react";
import { useApi } from "@/lib/client";
import { formatMinutes } from "@/lib/focus-math";
import { axisProps, ChartCard, ChartCardSkeleton, ChartTooltip, useChartColors } from "@/components/dashboard/chart-kit";
import { openFocus } from "./focus-timer";

type FocusStats = { days: { date: string; minutes: number }[]; total: number; sessions: number; topTasks: { taskId: string; title: string; minutes: number }[] };

const weekday = (key: string) => new Date(`${key}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
const fullDay = (key: string) => new Date(`${key}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });

/** Insights card: focused minutes per day for the last 7 days, from focus sessions. */
export function FocusWeekCard() {
  const { data, error } = useApi<FocusStats>("/api/focus/stats?days=7");
  const c = useChartColors();
  const ax = axisProps(c);
  if (!data && !error) return <ChartCardSkeleton height={220} />;
  const days = (data?.days ?? []).map((d) => ({ ...d, day: weekday(d.date), fullLabel: fullDay(d.date) }));
  const total = data?.total ?? 0;
  const best = days.reduce((m, d) => (d.minutes > m.minutes ? d : m), { minutes: 0, fullLabel: "" } as { minutes: number; fullLabel: string });
  return (
    <ChartCard
      title="Focus time"
      subtitle={
        error
          ? "Couldn't load focus sessions"
          : total
            ? `${formatMinutes(total)} in the last 7 days · ${data!.sessions} session${data!.sessions === 1 ? "" : "s"}${best.minutes ? ` · best: ${best.fullLabel.split(" ")[0]}` : ""}`
            : "Last 7 days"
      }
      empty={!total}
      emptyIcon={Timer}
      emptyText="No focus sessions this week. Start one from any task's menu."
      action={
        <button type="button" onClick={() => openFocus(null)} className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-primary hover:bg-primary-soft">
          <Timer className="h-3.5 w-3.5" /> Focus
        </button>
      }
    >
      <div className="flex h-full flex-col gap-3 md:flex-row">
        <div className="h-full min-h-0 min-w-0 flex-1">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={days} margin={{ top: 4, right: 4, bottom: 0, left: -24 }}>
              <CartesianGrid vertical={false} stroke={c.border} strokeDasharray="3 3" />
              <XAxis dataKey="day" {...ax} />
              <YAxis {...ax} allowDecimals={false} />
              <Tooltip cursor={{ fill: c.surface2 }} content={<ChartTooltip format={(v) => formatMinutes(v)} />} />
              <Bar dataKey="minutes" name="Focused" fill={c.primary} radius={[4, 4, 0, 0]} maxBarSize={30} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        {!!data?.topTasks.length && (
          <ul className="hidden w-[220px] shrink-0 flex-col gap-2 md:flex" aria-label="Most focused tasks">
            {data.topTasks.map((t) => (
              <li key={t.taskId} className="flex items-center gap-2 text-[12.5px]">
                <span className="min-w-0 flex-1 truncate text-fg-2">{t.title}</span>
                <span className="shrink-0 font-medium tabular-nums">{formatMinutes(t.minutes)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ChartCard>
  );
}
