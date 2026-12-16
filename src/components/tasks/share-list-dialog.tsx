"use client";
import Link from "next/link";
import { useState } from "react";
import { RefreshCw, Share, Trash2 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/misc";
import { toast, toastError } from "@/components/ui/toast";
import { confirm } from "@/components/ui/confirm";
import { api, useApi } from "@/lib/client";
import { CopyField, shareLink } from "@/components/share/copy-field";

type Link = { id: string; scope: string | null; title: string | null; url: string | null; snapshotAt: string | null; count: number };
type Links = { available: boolean; reason?: string; items: Link[] };
type Named = { items: { id: string; name: string }[] };

const VIEWS = [
  { value: "view:today", label: "Today" },
  { value: "view:upcoming", label: "Upcoming" },
  { value: "view:all", label: "All open tasks" },
];

/** Tasks → Share: read-only snapshot links for a list (a project or a smart list). */
export function ShareListDialog({ open, onOpenChange, defaultScope }: { open: boolean; onOpenChange: (o: boolean) => void; defaultScope: string }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Share a list" description="Send a read-only copy of a list to anyone. They don't need an account.">
      {open && <Body defaultScope={defaultScope} />}
    </Dialog>
  );
}

function Body({ defaultScope }: { defaultScope: string }) {
  const { data, isLoading, mutate } = useApi<Links>("/api/share-links");
  const projects = useApi<Named>("/api/projects").data?.items ?? [];
  const [scope, setScope] = useState(defaultScope);
  const [busy, setBusy] = useState<string | null>(null);

  async function create() {
    setBusy("new");
    try {
      const { item } = await api.post<{ item: Link }>("/api/share-links", { scope });
      await mutate((d) => (d ? { ...d, items: [item, ...d.items] } : d), { revalidate: false });
      toast.success("Link ready to share");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  async function update(l: Link) {
    setBusy(l.id);
    try {
      const { item } = await api.patch<{ item: Link }>(`/api/share-links/${l.id}`, {});
      await mutate((d) => (d ? { ...d, items: d.items.map((x) => (x.id === l.id ? item : x)) } : d), { revalidate: false });
      toast.success("Shared copy updated");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  async function stop(l: Link) {
    const ok = await confirm({ title: `Stop sharing “${l.title ?? "this list"}”?`, body: "The link stops working for everyone who has it.", confirmLabel: "Stop sharing", destructive: true });
    if (!ok) return;
    setBusy(l.id);
    try {
      await api.delete(`/api/share-links/${l.id}`);
      await mutate((d) => (d ? { ...d, items: d.items.filter((x) => x.id !== l.id) } : d), { revalidate: false });
      toast.success("Sharing stopped");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  if (isLoading && !data) return <Skeleton className="h-24 w-full" />;
  if (data && !data.available) return <p className="rounded-[10px] bg-surface-2 px-3 py-2 text-[13px] text-fg-2">{data.reason}</p>;

  return (
    <div className="flex flex-col gap-5">
      <Link href="/shared" className="rounded-[12px] border border-line bg-surface-2 px-3 py-2.5 text-[13px] text-fg-2 hover:text-fg">
        <span className="font-medium text-fg">Want people to edit it with you?</span> Share a project as an editable list and invite them, or make a team. Open Shared →
      </Link>
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium text-fg-3">List</span>
          <div className="flex gap-2">
            <Select value={scope} onChange={(e) => setScope(e.target.value)} className="min-w-0 flex-1">
              {VIEWS.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label}
                </option>
              ))}
              {projects.length > 0 && (
                <optgroup label="Projects">
                  {projects.map((p) => (
                    <option key={p.id} value={`project:${p.id}`}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </Select>
            <Button loading={busy === "new"} onClick={() => void create()}>
              Create link
            </Button>
          </div>
        </label>
        <p className="text-[12px] text-fg-3">
          Shares titles, due dates, priority and subtasks as they are now. Descriptions, notes, tags and files stay private. It&apos;s a copy: update it when the list changes.
        </p>
      </div>

      {data && data.items.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="text-[15px] font-semibold">Read-only links</h3>
          {data.items.map((l) => (
            <div key={l.id} className="flex flex-col gap-2 rounded-[14px] border border-line p-3">
              <div className="flex items-baseline justify-between gap-2">
                <p className="truncate text-[14px] font-medium">{l.title ?? "List"}</p>
                <p className="shrink-0 text-[12px] text-fg-3">
                  {l.count} task{l.count === 1 ? "" : "s"}
                  {l.snapshotAt && ` · ${formatDistanceToNow(new Date(l.snapshotAt), { addSuffix: true })}`}
                </p>
              </div>
              {l.url ? <CopyField value={l.url} label="Share link" /> : <p className="text-[12px] text-fg-3">This link can&apos;t be shown again. Stop sharing it and make a new one.</p>}
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="outline" loading={busy === l.id} onClick={() => void update(l)}>
                  {busy !== l.id && <RefreshCw className="h-3.5 w-3.5" />} Update copy
                </Button>
                {l.url && typeof navigator !== "undefined" && "share" in navigator && (
                  <Button size="sm" variant="outline" onClick={() => void shareLink(l.title ?? "My list", l.url!)}>
                    <Share className="h-3.5 w-3.5" /> Send
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="text-danger" disabled={busy === l.id} onClick={() => void stop(l)}>
                  <Trash2 className="h-3.5 w-3.5" /> Stop sharing
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
