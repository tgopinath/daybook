"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, Coffee, Minus, Plus, Square, Timer, X } from "lucide-react";
import { create } from "@/components/ui/store";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast, toastError } from "@/components/ui/toast";
import { api, refresh, useApi } from "@/lib/client";
import { cn } from "@/lib/utils";
import { FOCUS_DEFAULT, FOCUS_LIMITS, FOCUS_PRESETS, clampBreak, clampFocus, formatClock, formatMinutes, progressOf, remainingMs } from "@/lib/focus-math";
import { useNotificationPermission } from "@/components/notifications/reminder-runner";

/* ------------------------------------------------------------------ */
/* Types + global opener                                               */
/* ------------------------------------------------------------------ */

export type FocusTask = { id: string; title: string };

export type WireFocus = {
  id: string;
  kind: "focus" | "break";
  taskId: string | null;
  task: { id: string; title: string; focusMinutes: number } | null;
  plannedMinutes: number;
  breakMinutes: number;
  startedAt: string;
  endsAt: string;
  endedAt: string | null;
  minutes: number;
  status: "RUNNING" | "COMPLETED" | "CANCELLED";
};

const startStore = create<{ open: boolean; task: FocusTask | null; nonce: number }>({ open: false, task: null, nonce: 0 });
const sheetStore = create<{ open: boolean }>({ open: false });

/** Opens the "Start focus" sheet for a task (or a free session when no task). */
export function openFocus(task?: FocusTask | null) {
  startStore.set((s) => ({ open: true, task: task ?? null, nonce: s.nonce + 1 }));
}

const LENGTHS_KEY = "pad:focus-lengths";
function readLengths(): { focus: number; break: number } {
  try {
    const v = JSON.parse(localStorage.getItem(LENGTHS_KEY) ?? "null");
    if (v && typeof v.focus === "number" && typeof v.break === "number") return { focus: clampFocus(v.focus), break: clampBreak(v.break) };
  } catch {}
  return FOCUS_DEFAULT;
}

const FOCUS_KEYS = ["/api/focus", "/api/tasks", "/api/dashboard"];

export function useFocus() {
  return useApi<{ active: WireFocus | null }>("/api/focus", { revalidateOnFocus: true, refreshInterval: (d) => (d?.active ? 60_000 : 0) });
}

async function startSession(input: { taskId: string | null; kind: "focus" | "break"; minutes: number; breakMinutes: number }) {
  const res = await api.post<{ active: WireFocus }>("/api/focus", input);
  refresh(...FOCUS_KEYS);
  return res.active;
}

async function endSession(id: string, action: "finish" | "stop" | "cancel") {
  const res = await api.patch<{ session: WireFocus; logged: number }>(`/api/focus/${id}`, { action });
  refresh(...FOCUS_KEYS);
  return res;
}

/* ------------------------------------------------------------------ */
/* Host: start sheet + running timer                                   */
/* ------------------------------------------------------------------ */

export function FocusHost() {
  const { data, mutate } = useFocus();
  const active = data?.active ?? null;
  const now = useNow(active ? 1000 : null);
  const ending = useRef<string | null>(null);
  const seen = useRef<WireFocus | null>(null);

  // Remember the running session so we can tell when it ended elsewhere (dispatcher, other device).
  useEffect(() => {
    const prev = seen.current;
    if (prev && !active && ending.current !== prev.id && remainingMs(prev.endsAt) === 0) {
      announce(prev, prev.kind === "focus" ? prev.plannedMinutes : 0, false);
    }
    seen.current = active;
  }, [active]);

  // Reaching zero while the app is in front: finish here, chime, offer the next step.
  // In a background tab the server dispatcher finishes it and sends a push instead.
  useEffect(() => {
    if (!active || remainingMs(active.endsAt, now) > 0 || ending.current === active.id) return;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    ending.current = active.id;
    void endSession(active.id, "finish")
      .then((r) => {
        void mutate({ active: null }, { revalidate: true });
        announce(active, r.logged, true);
      })
      .catch(() => (ending.current = null));
  }, [active, now, mutate]);

  // Coming back to the tab: re-read (the session may have ended meanwhile).
  useEffect(() => {
    const on = () => document.visibilityState === "visible" && void mutate();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [mutate]);

  // Remaining time in the tab title, like a native timer.
  useEffect(() => {
    if (!active) return;
    const base = document.title.replace(/^\d+:\d{2}(?::\d{2})? · /, "");
    document.title = `${formatClock(remainingMs(active.endsAt, now))} · ${base}`;
    return () => {
      document.title = document.title.replace(/^\d+:\d{2}(?::\d{2})? · /, "");
    };
  }, [active, now]);

  return (
    <>
      <StartSheet />
      <AnimatePresence>{active && <FocusPill key={active.id} s={active} now={now} />}</AnimatePresence>
      {active && <FocusSheet s={active} now={now} />}
    </>
  );
}

function announce(s: WireFocus, logged: number, inApp: boolean) {
  if (inApp) chime();
  const task = s.task ? { id: s.task.id, title: s.task.title } : null;
  if (s.kind === "focus") {
    toast.success(`Focus done${logged ? `: ${formatMinutes(logged)}` : ""}${task ? ` on ${task.title}` : ""}. Take a ${s.breakMinutes}-minute break.`, {
      duration: 15000,
      action: { label: "Start break", onClick: () => void startSession({ taskId: s.taskId, kind: "break", minutes: s.breakMinutes, breakMinutes: s.breakMinutes }).catch(toastError) },
    });
  } else {
    const lengths = readLengths();
    toast.info("Break's over. Ready for the next one?", {
      duration: 15000,
      action: { label: "Start focus", onClick: () => void startSession({ taskId: s.taskId, kind: "focus", minutes: lengths.focus, breakMinutes: lengths.break }).catch(toastError) },
    });
  }
}

/** A short two-tone chime and a vibration on phones. Silently skipped where audio isn't allowed. */
function chime() {
  try {
    navigator.vibrate?.([180, 80, 180]);
  } catch {}
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.connect(g);
      g.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.22;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.2, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.start(t);
      o.stop(t + 0.4);
    });
    setTimeout(() => void ctx.close(), 1200);
  } catch {}
}

function useNow(intervalMs: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!intervalMs) return;
    setNow(Date.now());
    const h = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(h);
  }, [intervalMs]);
  return now;
}

/* ------------------------------------------------------------------ */
/* Start sheet                                                         */
/* ------------------------------------------------------------------ */

function StartSheet() {
  const s = startStore.use();
  if (!s.nonce) return null;
  return <StartSheetBody key={s.nonce} open={s.open} task={s.task} />;
}

function StartSheetBody({ open, task }: { open: boolean; task: FocusTask | null }) {
  const { data } = useFocus();
  const [lengths, setLengths] = useState(FOCUS_DEFAULT);
  const [busy, setBusy] = useState(false);
  const permission = useNotificationPermission();
  useEffect(() => setLengths(readLengths()), []);
  const close = () => startStore.set({ open: false });
  const running = data?.active;

  const start = async () => {
    setBusy(true);
    try {
      localStorage.setItem(LENGTHS_KEY, JSON.stringify(lengths));
    } catch {}
    try {
      await startSession({ taskId: task?.id ?? null, kind: "focus", minutes: lengths.focus, breakMinutes: lengths.break });
      close();
      sheetStore.set({ open: true });
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && close()}
      title="Focus session"
      description={task ? task.title : "A timer without a task"}
      size="sm"
      footer={
        <div className="flex w-full items-center gap-2">
          <Button variant="ghost" onClick={close} className="mr-auto">
            Cancel
          </Button>
          <Button size="lg" onClick={() => void start()} loading={busy} className="min-w-[140px]">
            <Timer className="h-4 w-4" /> Start {lengths.focus} min
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div role="radiogroup" aria-label="Preset" className="grid grid-cols-3 gap-1.5">
          {FOCUS_PRESETS.map((p) => {
            const on = p.focus === lengths.focus && p.break === lengths.break;
            return (
              <button
                key={p.label}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setLengths({ focus: p.focus, break: p.break })}
                className={cn("h-11 rounded-[10px] border text-[14px] font-medium tabular-nums transition-colors", on ? "border-primary bg-primary-soft text-primary" : "border-line text-fg-2 hover:bg-surface-2")}
              >
                {p.label}
              </button>
            );
          })}
        </div>
        <Stepper label="Focus" unit="min" value={lengths.focus} min={FOCUS_LIMITS.focus.min} max={FOCUS_LIMITS.focus.max} step={5} onChange={(v) => setLengths((l) => ({ ...l, focus: v }))} />
        <Stepper label="Break" unit="min" value={lengths.break} min={FOCUS_LIMITS.break.min} max={FOCUS_LIMITS.break.max} step={1} onChange={(v) => setLengths((l) => ({ ...l, break: v }))} />
        {running && (
          <p className="rounded-lg bg-warning-soft px-3 py-2 text-[12.5px] text-warning-text">
            A {running.kind === "focus" ? "focus session" : "break"} is running{running.task ? ` on ${running.task.title}` : ""}. Starting this one ends it and keeps the minutes you've done.
          </p>
        )}
        {permission === "default" ? (
          <button
            type="button"
            onClick={() => void Notification.requestPermission().catch(() => undefined)}
            className="inline-flex items-center gap-1.5 self-start text-[12.5px] font-medium text-primary"
          >
            <Bell className="h-3.5 w-3.5" /> Allow notifications so you hear when it ends in the background
          </button>
        ) : (
          <p className="text-[12px] text-fg-3">
            The timer keeps going if you switch apps or reload.{" "}
            {permission === "granted" ? "You'll get a notification when it ends." : "Turn on notifications in Settings to hear when it ends in the background."}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function Stepper({ label, unit, value, min, max, step, onChange }: { label: string; unit: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  const set = (v: number) => onChange(Math.min(max, Math.max(min, v)));
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[14px] font-medium text-fg-2">{label}</span>
      <div className="flex items-center gap-1.5">
        <button type="button" aria-label={`Less ${label.toLowerCase()} time`} disabled={value <= min} onClick={() => set(value - step)} className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] border border-line text-fg-2 hover:bg-surface-2 disabled:opacity-40">
          <Minus className="h-4 w-4" />
        </button>
        <label className="flex h-11 w-[84px] items-center justify-center gap-1 rounded-[10px] bg-surface-2 text-[16px] font-semibold tabular-nums">
          <input
            type="number"
            inputMode="numeric"
            aria-label={`${label} minutes`}
            min={min}
            max={max}
            value={value}
            onChange={(e) => onChange(Number(e.target.value) || min)}
            onBlur={(e) => set(Number(e.target.value) || min)}
            className="w-9 bg-transparent text-right outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
          />
          <span className="text-[12px] font-normal text-fg-3">{unit}</span>
        </label>
        <button type="button" aria-label={`More ${label.toLowerCase()} time`} disabled={value >= max} onClick={() => set(value + step)} className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] border border-line text-fg-2 hover:bg-surface-2 disabled:opacity-40">
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Running timer: floating pill + full sheet                           */
/* ------------------------------------------------------------------ */

function Ring({ progress, size, stroke, children, tone }: { progress: number; size: number; stroke: number; children?: React.ReactNode; tone: "focus" | "break" }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-surface-2" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - progress)}
          className={cn("transition-[stroke-dashoffset] duration-1000 ease-linear", tone === "focus" ? "stroke-primary" : "stroke-success")}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">{children}</div>
    </div>
  );
}

function FocusPill({ s, now }: { s: WireFocus; now: number }) {
  const left = remainingMs(s.endsAt, now);
  const { open } = sheetStore.use();
  if (open) return null;
  return (
    <motion.button
      type="button"
      initial={{ opacity: 0, y: 16, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 16, scale: 0.96 }}
      transition={{ duration: 0.18 }}
      onClick={() => sheetStore.set({ open: true })}
      aria-label={`${s.kind === "focus" ? "Focus" : "Break"} timer, ${formatClock(left)} left. Open timer`}
      className="fixed right-4 bottom-[calc(76px+env(safe-area-inset-bottom))] z-40 flex h-12 max-w-[min(320px,calc(100vw-32px))] items-center gap-2.5 rounded-full border border-line bg-surface py-1 pr-4 pl-1.5 shadow-pop md:right-6 md:bottom-6"
    >
      <Ring progress={progressOf(s.startedAt, s.endsAt, now)} size={38} stroke={3.5} tone={s.kind}>
        {s.kind === "focus" ? <Timer className="h-4 w-4 text-primary" /> : <Coffee className="h-4 w-4 text-success" />}
      </Ring>
      <span className="text-[15px] font-semibold tabular-nums">{formatClock(left)}</span>
      <span className="min-w-0 truncate text-[12.5px] text-fg-3">{s.kind === "break" ? "Break" : (s.task?.title ?? "Focus")}</span>
    </motion.button>
  );
}

function FocusSheet({ s, now }: { s: WireFocus; now: number }) {
  const { open } = sheetStore.use();
  const [busy, setBusy] = useState<string | null>(null);
  const left = remainingMs(s.endsAt, now);
  const close = () => sheetStore.set({ open: false });
  const focus = s.kind === "focus";

  const end = async (action: "stop" | "cancel") => {
    setBusy(action);
    try {
      const r = await endSession(s.id, action);
      close();
      if (focus && action === "stop") toast.success(r.logged ? `Logged ${formatMinutes(r.logged)} of focus${s.task ? ` on ${s.task.title}` : ""}` : "Stopped. Less than a minute, so nothing was logged.");
      else toast.info(focus ? "Focus session discarded" : "Break skipped");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()} title={focus ? "Focusing" : "On a break"} description={focus ? (s.task?.title ?? "No task") : "Step away for a moment"} size="sm">
      <div className="flex flex-col items-center gap-5 py-2">
        <Ring progress={progressOf(s.startedAt, s.endsAt, now)} size={220} stroke={10} tone={s.kind}>
          <div className="flex flex-col items-center">
            <span className="font-display text-[44px] leading-none font-semibold tabular-nums">{formatClock(left)}</span>
            <span className="mt-2 text-[12.5px] text-fg-3">
              {focus ? `of ${s.plannedMinutes} min · then ${s.breakMinutes} min break` : `${s.plannedMinutes} min break`}
            </span>
          </div>
        </Ring>
        {focus && s.task && s.task.focusMinutes > 0 && <p className="text-[12.5px] text-fg-3">{formatMinutes(s.task.focusMinutes)} focused on this task so far</p>}
        <div className="grid w-full grid-cols-2 gap-2">
          {focus ? (
            <>
              <Button variant="outline" size="lg" loading={busy === "cancel"} disabled={!!busy} onClick={() => void end("cancel")}>
                <X className="h-4 w-4" /> Discard
              </Button>
              <Button size="lg" loading={busy === "stop"} disabled={!!busy} onClick={() => void end("stop")}>
                <Square className="h-4 w-4" /> Stop &amp; log
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" size="lg" onClick={close}>
                Hide
              </Button>
              <Button size="lg" loading={busy === "cancel"} disabled={!!busy} onClick={() => void end("cancel")}>
                Skip break
              </Button>
            </>
          )}
        </div>
        <p className="text-center text-[12px] text-fg-3">The timer keeps running if you close this, switch apps or reload.</p>
      </div>
    </Dialog>
  );
}
