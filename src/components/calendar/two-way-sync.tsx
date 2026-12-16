"use client";
import { useEffect, useRef, useState } from "react";
import { RefreshCw, Unplug } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { toast, toastError } from "@/components/ui/toast";
import { confirm } from "@/components/ui/confirm";
import { api, refresh, useApi } from "@/lib/client";

type Provider = { id: "google" | "microsoft"; label: string; configured: boolean; needs: string | null };
type Conn = { id: string; provider: "google" | "microsoft"; accountEmail: string | null; lastSyncedAt: string | null; lastError: string | null; linked: number };
export type Connections = { available: boolean; reason?: string; providers: Provider[]; items: Conn[] };
type SyncResult = { results: { provider: string; ok: boolean; skipped?: boolean; error?: string; stats?: Record<string, number> }[] };

const CONNECT_MESSAGES: Record<string, [ok: boolean, text: string]> = {
  connected: [true, "Calendar connected and synced"],
  connected_sync_failed: [false, "Calendar connected, but the first sync failed. It'll try again shortly."],
  cancelled: [false, "Connecting was cancelled"],
  denied: [false, "Calendar access wasn't granted"],
  expired: [false, "That took too long. Try connecting again."],
  not_configured: [false, "That calendar isn't set up on this server yet"],
  no_encryption: [false, "Calendar sync needs VAULT_ENCRYPTION_KEY on the server"],
  no_refresh: [false, "Google didn't allow offline access. Remove My Diary in your Google account's third-party access, then connect again."],
  needs_migration: [false, "Calendar sync needs a database update first"],
  demo: [false, "Connecting real calendars isn't available in the demo"],
  error: [false, "Couldn't connect the calendar. Try again."],
};

/** Shows the result of a connect round-trip (/calendar?cs=…) once, then cleans the address bar. */
export function useConnectResult() {
  useEffect(() => {
    const url = new URL(window.location.href);
    const cs = url.searchParams.get("cs");
    if (!cs) return;
    const [ok, text] = CONNECT_MESSAGES[cs] ?? CONNECT_MESSAGES.error!;
    if (ok) toast.success(text);
    else toast.error(text);
    url.searchParams.delete("cs");
    window.history.replaceState(null, "", url.pathname + url.search);
    if (ok) void refresh("/api/events", "/api/calendar");
  }, []);
}

/** Opening the Calendar page syncs connected calendars that are more than 2 minutes stale. */
export function useAutoSync() {
  const { data } = useApi<Connections>("/api/calendar/connections", { revalidateOnFocus: false });
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current || !data?.available || !data.items.length) return;
    const stale = data.items.some((c) => !c.lastSyncedAt || Date.now() - new Date(c.lastSyncedAt).getTime() > 120_000);
    if (!stale) return;
    ran.current = true;
    void api
      .post<SyncResult>("/api/calendar/connections/sync")
      .then((r) => {
        if (r.results.some((x) => x.stats && Object.values(x.stats).some((n) => n > 0))) void refresh("/api/events");
        void refresh("/api/calendar/connections");
      })
      .catch(() => {});
  }, [data]);
}

export function TwoWaySection() {
  const { data, isLoading, mutate } = useApi<Connections>("/api/calendar/connections");
  const [busy, setBusy] = useState<string | null>(null);

  async function syncNow() {
    setBusy("sync");
    try {
      const r = await api.post<SyncResult>("/api/calendar/connections/sync");
      const failed = r.results.find((x) => !x.ok);
      if (failed) toast.error(failed.error ?? "Sync failed");
      else toast.success("Calendars synced");
      void refresh("/api/events");
      void mutate();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  async function disconnect(c: Conn, label: string) {
    const ok = await confirm({ title: `Disconnect ${label}?`, body: "Events already copied stay in both calendars; they just stop syncing.", confirmLabel: "Disconnect" });
    if (!ok) return;
    setBusy(c.id);
    try {
      await api.delete(`/api/calendar/connections/${c.id}`);
      void mutate();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  if (isLoading && !data) return <Skeleton className="h-20 w-full" />;
  if (!data) return null;
  if (!data.available) return <p className="rounded-[10px] bg-surface-2 px-3 py-2 text-[13px] text-fg-2">{data.reason}</p>;

  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-[13px] text-fg-2">
        Sign in to your calendar and changes go both ways: events you add, edit or delete here show up there, and theirs show up here. It syncs when you open the calendar and every few minutes.
      </p>
      {data.providers.map((p) => {
        const c = data.items.find((x) => x.provider === p.id);
        return (
          <div key={p.id} className="flex flex-col gap-2 rounded-[14px] border border-line p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[14px] font-medium">{p.label}</p>
                <p className="truncate text-[12px] text-fg-3">
                  {c
                    ? `${c.accountEmail ?? "Connected"}${c.lastSyncedAt ? ` · synced ${formatDistanceToNow(new Date(c.lastSyncedAt), { addSuffix: true })}` : ""}`
                    : p.configured
                      ? "Not connected"
                      : "Not set up on this server yet"}
                </p>
              </div>
              {c ? (
                <Button size="sm" variant="ghost" loading={busy === c.id} onClick={() => void disconnect(c, p.label)}>
                  {busy !== c.id && <Unplug className="h-3.5 w-3.5" />} Disconnect
                </Button>
              ) : (
                <Button size="sm" disabled={!p.configured} onClick={() => (window.location.href = `/api/calendar/connections/connect?provider=${p.id}`)}>
                  Connect
                </Button>
              )}
            </div>
            {c?.lastError && (
              <p className="text-[12px] text-danger">
                {c.lastError}{" "}
                {/connect again/i.test(c.lastError) && (
                  <a className="font-medium underline" href={`/api/calendar/connections/connect?provider=${p.id}`}>
                    Reconnect
                  </a>
                )}
              </p>
            )}
            {!p.configured && p.needs && <p className="text-[12px] text-fg-3">The server needs {p.needs}.</p>}
          </div>
        );
      })}
      {data.items.length > 0 && (
        <Button size="sm" variant="outline" className="self-start" loading={busy === "sync"} onClick={() => void syncNow()}>
          {busy !== "sync" && <RefreshCw className="h-3.5 w-3.5" />} Sync now
        </Button>
      )}
      <p className="text-[12px] text-fg-3">
        Syncs your main calendar, from 30 days ago onwards. Repeating events sync as a series (daily, weekly, monthly or yearly); a change to just one occurrence stays where you made it.
      </p>
    </div>
  );
}
