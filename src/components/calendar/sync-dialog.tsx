"use client";
import { useRef, useState } from "react";
import { ArrowLeftRight, Download, Link2, Upload } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { toast, toastError } from "@/components/ui/toast";
import { confirm } from "@/components/ui/confirm";
import { api, refresh, SUMMARY_KEYS, useApi } from "@/lib/client";
import { CopyField } from "@/components/share/copy-field";
import { TwoWaySection } from "./two-way-sync";

type Sub = { available: boolean; reason?: string; url: string | null; createdAt?: string | null; lastUsedAt?: string | null };
type ImportResult = { imported: number; found: number; duplicates: number; skipped: number; simplified: number };

/** Calendar → Sync: subscribe link (ICS feed), .ics download and .ics import. */
export function CalendarSyncDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Sync with other calendars" description="Two-way sync with Google Calendar or Outlook, or a one-way link for any calendar app.">
      {open && (
        <div className="flex flex-col gap-6">
          <Section icon={ArrowLeftRight} title="Two-way sync">
            <TwoWaySection />
          </Section>
          <SubscribeSection />
          <FileSection />
          <p className="text-[12px] text-fg-3">
            The subscribe link and .ics files are one-way. For changes to come back here, use two-way sync above.
          </p>
        </div>
      )}
    </Dialog>
  );
}

function Section({ icon: Icon, title, children }: { icon: typeof Link2; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="flex items-center gap-2 text-[15px] font-semibold">
        <Icon className="h-4 w-4 text-primary" /> {title}
      </h3>
      {children}
    </section>
  );
}

function SubscribeSection() {
  const { data, isLoading, mutate } = useApi<Sub>("/api/calendar/subscription");
  const [busy, setBusy] = useState(false);

  async function create(reset = false) {
    if (reset) {
      const ok = await confirm({ title: "Make a new link?", body: "The old link stops working. Calendars subscribed to it stop updating until you add the new one.", confirmLabel: "Make new link" });
      if (!ok) return;
    }
    setBusy(true);
    try {
      await mutate(await api.post<Sub>("/api/calendar/subscription"), { revalidate: false });
      toast.success(reset ? "New link made" : "Subscribe link ready");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    const ok = await confirm({ title: "Turn off the subscribe link?", body: "Calendars subscribed to it stop updating.", confirmLabel: "Turn off", destructive: true });
    if (!ok) return;
    setBusy(true);
    try {
      await api.delete("/api/calendar/subscription");
      await mutate({ available: true, url: null }, { revalidate: false });
      toast.success("Subscribe link turned off");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section icon={Link2} title="Subscribe link">
      {isLoading && !data ? (
        <Skeleton className="h-9 w-full" />
      ) : !data?.available ? (
        <p className="rounded-[10px] bg-surface-2 px-3 py-2 text-[13px] text-fg-2">{data?.reason ?? "Not available right now."}</p>
      ) : !data.url ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-[13.5px] text-fg-2">Add your My Diary events to Google Calendar or Outlook. They stay up to date on their own.</p>
          <Button size="sm" loading={busy} onClick={() => void create()}>
            Create subscribe link
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          <CopyField value={data.url} label="Subscribe link" />
          <ul className="list-disc space-y-1 pl-5 text-[13px] text-fg-2">
            <li>
              <b className="font-medium text-fg">Google Calendar</b> (on a computer): Other calendars → + → From URL, then paste the link.
            </li>
            <li>
              <b className="font-medium text-fg">Outlook</b>: Add calendar → Subscribe from web.
            </li>
            <li>
              <b className="font-medium text-fg">iPhone or Mac</b>: Settings → Calendar → Accounts → Add subscribed calendar.
            </li>
          </ul>
          <p className="text-[12px] text-fg-3">
            Read-only. Google and Outlook check for changes every few hours, so new events can take a while to show up. Anyone with the link can see your events, so keep it private.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" loading={busy} onClick={() => void create(true)}>
              Make new link
            </Button>
            <Button size="sm" variant="ghost" className="text-danger" disabled={busy} onClick={() => void turnOff()}>
              Turn off
            </Button>
          </div>
        </div>
      )}
    </Section>
  );
}

function FileSection() {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 2_000_000) return toast.error("That file is too big (2 MB at most)");
    setBusy(true);
    try {
      const ics = await file.text();
      const r = await api.post<ImportResult>("/api/calendar/import", { ics });
      refresh("/api/events", "/api/calendar", ...SUMMARY_KEYS);
      if (!r.found) toast.info("No events found in that file");
      else {
        const extra = [r.duplicates && `${r.duplicates} already here`, r.simplified && `${r.simplified} repeat${r.simplified === 1 ? "s" : ""} added once`].filter(Boolean).join(", ");
        toast.success(`Imported ${r.imported} event${r.imported === 1 ? "" : "s"}${extra ? ` (${extra})` : ""}`);
      }
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <Section icon={Download} title="Files">
      <p className="text-[13.5px] text-fg-2">Download your events as an .ics file, or bring in events from Google, Outlook or any calendar app.</p>
      <div className="flex flex-wrap gap-2">
        <a
          href="/api/calendar/export"
          download
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[14px] font-medium text-fg transition-colors hover:bg-surface-2"
        >
          <Download className="h-3.5 w-3.5" /> Download .ics
        </a>
        <Button size="sm" variant="outline" loading={busy} onClick={() => input.current?.click()}>
          {!busy && <Upload className="h-3.5 w-3.5" />} Import .ics
        </Button>
        <input ref={input} type="file" accept=".ics,text/calendar" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
      </div>
      <p className="text-[12px] text-fg-3">Events already in your calendar are skipped, so importing the same file twice is safe.</p>
    </Section>
  );
}
