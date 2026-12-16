"use client";
import { useState } from "react";
import { Share, UserPlus, X } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { toast, toastError } from "@/components/ui/toast";
import { api } from "@/lib/client";
import { CopyField, shareLink } from "@/components/share/copy-field";

export type Invite = { id: string; role: "editor" | "viewer"; email: string | null; url: string | null; state: string; uses: number; maxUses: number; expiresAt: string };

/** Make and cancel join links for a shared list or a team. Owner only. */
export function InvitePanel({ endpoint, name, invites, onChange }: { endpoint: string; name: string; invites: Invite[]; onChange: () => void }) {
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [email, setEmail] = useState("");
  const [multi, setMulti] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  async function create() {
    setBusy("new");
    try {
      const r = await api.post<{ item: Invite; emailed: boolean }>(endpoint, { role, email: email.trim(), maxUses: multi ? 25 : 1 });
      toast.success(r.emailed ? `Invite emailed to ${email.trim()}` : "Invite link ready. Copy it and send it.");
      setEmail("");
      onChange();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  async function revoke(i: Invite) {
    setBusy(i.id);
    try {
      await api.delete(`/api/invites/${i.id}`);
      onChange();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input type="email" inputMode="email" placeholder="Email (optional)" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email to send the invite to" className="w-full min-w-0 sm:flex-1" />
        <div className="flex gap-2">
          <Select value={role} onChange={(e) => setRole(e.target.value as "editor" | "viewer")} aria-label="Role" className="flex-1 sm:w-[120px]">
            <option value="editor">Can edit</option>
            <option value="viewer">Can view</option>
          </Select>
          <Button loading={busy === "new"} onClick={() => void create()}>
            {busy !== "new" && <UserPlus className="h-4 w-4" />} Invite
          </Button>
        </div>
      </div>
      <label className="flex items-center gap-2 text-[13px] text-fg-2">
        <input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} className="h-4 w-4 accent-[var(--primary)]" />
        One link for several people (up to 25)
      </label>
      <p className="text-[12px] text-fg-3">People join with their own My Diary account. Links expire after 14 days.</p>
      {invites.map((i) => (
        <div key={i.id} className="flex flex-col gap-2 rounded-[12px] border border-line p-3">
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <span className="truncate text-fg-2">
              {i.role === "editor" ? "Can edit" : "Can view"}
              {i.email ? ` · ${i.email}` : ""}
              {i.maxUses > 1 ? ` · ${i.uses}/${i.maxUses} joined` : ""}
            </span>
            <span className="shrink-0 text-[12px] text-fg-3">expires {formatDistanceToNow(new Date(i.expiresAt), { addSuffix: true })}</span>
          </div>
          {i.url && <CopyField value={i.url} label="Invite link" />}
          <div className="flex gap-1.5">
            {i.url && typeof navigator !== "undefined" && "share" in navigator && (
              <Button size="sm" variant="outline" onClick={() => void shareLink(`Join “${name}” on My Diary`, i.url!)}>
                <Share className="h-3.5 w-3.5" /> Send
              </Button>
            )}
            <Button size="sm" variant="ghost" className="text-danger" loading={busy === i.id} onClick={() => void revoke(i)}>
              {busy !== i.id && <X className="h-3.5 w-3.5" />} Cancel invite
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function Avatar({ name, url, size = 28 }: { name: string; url?: string | null; size?: number }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} referrerPolicy="no-referrer" />
  ) : (
    <span className="grid shrink-0 place-items-center rounded-full bg-primary-soft text-[11px] font-semibold text-primary" style={{ width: size, height: size }} aria-hidden>
      {initials}
    </span>
  );
}
