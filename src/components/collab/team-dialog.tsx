"use client";
import { useEffect, useState } from "react";
import { LogOut, Trash2, X } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/misc";
import { toast, toastError } from "@/components/ui/toast";
import { confirm } from "@/components/ui/confirm";
import { api, useApi } from "@/lib/client";
import { Avatar, InvitePanel, type Invite } from "./invite-panel";

type TeamDetail = {
  item: { id: string; name: string; role: "owner" | "editor" | "viewer"; ownerId: string };
  people: { id: string; name: string; avatarUrl: string | null; role: string }[];
  lists: { id: string; name: string; color: string }[];
  invites: Invite[];
  me: string;
};

/** New team, or one team's people and invites. `teamId` null = closed. */
export function TeamDialog({ teamId, onClose }: { teamId: string | "new" | null; onClose: () => void }) {
  return (
    <Dialog open={teamId !== null} onOpenChange={(o) => !o && onClose()} title={teamId === "new" ? "New team" : "Team"} description={teamId === "new" ? "A group of people you share lists with." : undefined}>
      {teamId === "new" ? <NewTeam onDone={onClose} /> : teamId ? <TeamBody id={teamId} onGone={onClose} /> : null}
    </Dialog>
  );
}

function NewTeam({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    try {
      await api.post("/api/teams", { name: name.trim() });
      toast.success("Team created. Open it to invite people.");
      onDone();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Family, Flatmates" maxLength={60} className="min-w-0 flex-1" />
      <Button type="submit" loading={busy} disabled={!name.trim()}>
        Create
      </Button>
    </form>
  );
}

function TeamBody({ id, onGone }: { id: string; onGone: () => void }) {
  const { data, mutate } = useApi<TeamDetail>(`/api/teams/${id}`);
  const [name, setName] = useState("");
  useEffect(() => setName(data?.item.name ?? ""), [data?.item.name]);
  if (!data) return <Skeleton className="h-40 w-full" />;
  const owner = data.item.role === "owner";

  async function rename() {
    if (!name.trim() || name.trim() === data!.item.name) return;
    try {
      await api.patch(`/api/teams/${id}`, { name: name.trim() });
      void mutate();
    } catch (err) {
      toastError(err);
    }
  }
  async function setRole(userId: string, role: string) {
    try {
      await api.patch(`/api/teams/${id}/members/${userId}`, { role });
      void mutate();
    } catch (err) {
      toastError(err);
    }
  }
  async function remove(userId: string, nameOf: string) {
    if (!(await confirm({ title: `Remove ${nameOf}?`, body: "They lose access to the lists shared with this team.", confirmLabel: "Remove", destructive: true }))) return;
    try {
      await api.delete(`/api/teams/${id}/members/${userId}`);
      void mutate();
    } catch (err) {
      toastError(err);
    }
  }
  async function leaveOrDelete() {
    const ok = await confirm(
      owner
        ? { title: `Delete “${data!.item.name}”?`, body: "Lists shared with the team stay shared with the people you invited directly.", confirmLabel: "Delete team", destructive: true }
        : { title: `Leave “${data!.item.name}”?`, body: "You lose access to the lists shared with this team.", confirmLabel: "Leave", destructive: true },
    );
    if (!ok) return;
    try {
      await api.delete(`/api/teams/${id}`);
      onGone();
    } catch (err) {
      toastError(err);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {owner ? (
        <Input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void rename()} aria-label="Team name" maxLength={60} />
      ) : (
        <p className="text-[16px] font-semibold">{data.item.name}</p>
      )}
      <section className="flex flex-col gap-2">
        <h3 className="text-[14px] font-semibold">People</h3>
        {data.people.map((p) => (
          <div key={p.id} className="flex items-center gap-2.5">
            <Avatar name={p.name} url={p.avatarUrl} />
            <span className="min-w-0 flex-1 truncate text-[14px]">
              {p.name}
              {p.id === data.me ? " (you)" : ""}
            </span>
            {p.role === "owner" ? (
              <span className="text-[12px] text-fg-3">Owner</span>
            ) : owner ? (
              <>
                <Select value={p.role} onChange={(e) => void setRole(p.id, e.target.value)} aria-label={`${p.name}'s role`} className="h-8 w-[110px] text-[13px]">
                  <option value="editor">Can edit</option>
                  <option value="viewer">Can view</option>
                </Select>
                <Button size="icon-sm" variant="ghost" aria-label={`Remove ${p.name}`} onClick={() => void remove(p.id, p.name)}>
                  <X className="h-3.5 w-3.5" />
                </Button>
              </>
            ) : (
              <span className="text-[12px] text-fg-3">{p.role === "editor" ? "Can edit" : "Can view"}</span>
            )}
          </div>
        ))}
      </section>
      {data.lists.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-[14px] font-semibold">Lists shared with this team</h3>
          {data.lists.map((l) => (
            <a key={l.id} href={`/shared/${l.id}`} className="flex items-center gap-2 text-[14px] text-fg-2 hover:text-fg">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: l.color }} aria-hidden /> {l.name}
            </a>
          ))}
        </section>
      )}
      {owner && (
        <section className="flex flex-col gap-2">
          <h3 className="text-[14px] font-semibold">Invite people</h3>
          <InvitePanel endpoint={`/api/teams/${id}/invites`} name={data.item.name} invites={data.invites} onChange={() => void mutate()} />
        </section>
      )}
      <Button variant="ghost" className="self-start text-danger" onClick={() => void leaveOrDelete()}>
        {owner ? <Trash2 className="h-4 w-4" /> : <LogOut className="h-4 w-4" />} {owner ? "Delete team" : "Leave team"}
      </Button>
    </div>
  );
}
