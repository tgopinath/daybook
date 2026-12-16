"use client";
import Link from "next/link";
import { use, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, CalendarDays, LogOut, Trash2, UserPlus, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, PageHeader, SkeletonList, PRIORITY_META } from "@/components/ui/misc";
import { Checkbox, Input, Select } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";
import { toast, toastError } from "@/components/ui/toast";
import { confirm } from "@/components/ui/confirm";
import { api, refresh, useApi } from "@/lib/client";
import { Avatar, InvitePanel, type Invite } from "@/components/collab/invite-panel";
import { cn } from "@/lib/utils";

type Person = { id: string; name: string; avatarUrl: string | null; role: "owner" | "editor" | "viewer"; via: "owner" | "member" | "team" };
type Task = {
  id: string;
  title: string;
  dueDate: string | null;
  priority: "LOW" | "MEDIUM" | "HIGH";
  status: string;
  completedAt: string | null;
  subtasks: { id: string; title: string; done: boolean }[];
  assignment: { assigneeId: string | null; createdById: string | null; completedById: string | null; assignee: { id: string; name: string } | null } | null;
};
type Detail = {
  item: { id: string; name: string; color: string; projectId: string; role: Person["role"]; team: { id: string; name: string } | null; ownerId: string };
  people: Person[];
  tasks: Task[];
  invites: Invite[];
  me: string;
};

const ROLE = { owner: "Owner", editor: "Can edit", viewer: "Can view" } as const;

function fmtDue(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** One shared list: everyone with access sees the same tasks; editors add, assign and tick them off. Refreshes every 10 s. */
export default function SharedListPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const url = `/api/shared-lists/${id}`;
  const { data, error, mutate } = useApi<Detail>(url, { refreshInterval: 10_000 });
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [assignee, setAssignee] = useState("");
  const [adding, setAdding] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "mine">("all");
  const router = useRouter();

  const canEdit = data?.item.role === "owner" || data?.item.role === "editor";
  const tasks = useMemo(() => {
    const all = data?.tasks ?? [];
    return filter === "mine" ? all.filter((t) => t.assignment?.assigneeId === data?.me) : all;
  }, [data, filter]);
  const open = tasks.filter((t) => !t.completedAt);
  const done = tasks.filter((t) => t.completedAt);
  const nameOf = (uid: string | null | undefined) => data?.people.find((p) => p.id === uid)?.name;

  async function add() {
    if (!title.trim()) return;
    setAdding(true);
    try {
      await api.post(`${url}/tasks`, { title: title.trim(), dueDate: due || null, assigneeId: assignee || null });
      setTitle("");
      setDue("");
      void mutate();
      void refresh("/api/tasks");
    } catch (err) {
      toastError(err);
    } finally {
      setAdding(false);
    }
  }

  async function patch(t: Task, change: Record<string, unknown>) {
    // Optimistic: tick/assign shows at once, then the server copy replaces it.
    await mutate(
      (d) =>
        d && {
          ...d,
          tasks: d.tasks.map((x) =>
            x.id === t.id
              ? {
                  ...x,
                  ...("done" in change ? { completedAt: change.done ? new Date().toISOString() : null } : {}),
                  ...("assigneeId" in change ? { assignment: { ...(x.assignment ?? { createdById: null, completedById: null }), assigneeId: (change.assigneeId as string) ?? null, assignee: null } } : {}),
                }
              : x,
          ),
        },
      { revalidate: false },
    );
    try {
      await api.patch(`${url}/tasks/${t.id}`, change);
    } catch (err) {
      toastError(err);
    }
    void mutate();
    void refresh("/api/tasks");
  }

  async function remove(t: Task) {
    if (!(await confirm({ title: `Delete “${t.title}”?`, body: `It moves to ${data?.item.role === "owner" ? "your" : "the owner's"} Recently Deleted.`, confirmLabel: "Delete", destructive: true }))) return;
    try {
      await api.delete(`${url}/tasks/${t.id}`);
      void mutate();
    } catch (err) {
      toastError(err);
    }
  }

  async function leave() {
    const owner = data?.item.role === "owner";
    const ok = await confirm(
      owner
        ? { title: "Stop sharing this list?", body: "Everyone else loses access. The tasks stay in your project.", confirmLabel: "Stop sharing", destructive: true }
        : { title: "Leave this list?", body: "You won't see it any more unless you're invited again.", confirmLabel: "Leave", destructive: true },
    );
    if (!ok) return;
    try {
      await api.delete(url);
      toast.success(owner ? "Sharing stopped" : "You left the list");
      router.push("/shared");
    } catch (err) {
      toastError(err);
    }
  }

  if (error && !data)
    return (
      <div className="mx-auto w-full max-w-[760px]">
        <Card className="p-6">
          <p className="text-[15px] font-semibold">Can&apos;t open this list</p>
          <p className="mt-1 text-[14px] text-fg-2">{error.message}</p>
          <Link href="/shared" className="mt-3 inline-block text-[14px] font-medium text-primary">
            Back to Shared
          </Link>
        </Card>
      </div>
    );
  if (!data) return <SkeletonList rows={6} />;

  const row = (t: Task) => (
    <div key={t.id} className="flex items-start gap-3 px-3 py-2.5">
      <div className="pt-0.5">
        <Checkbox checked={!!t.completedAt} onChange={(v) => canEdit && void patch(t, { done: v })} color={data.item.color} />
      </div>
      <div className="min-w-0 flex-1">
        <p className={cn("text-[15px] break-words", t.completedAt && "text-fg-3 line-through")}>{t.title}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-fg-3">
          {t.dueDate && (
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="h-3 w-3" /> {fmtDue(t.dueDate)}
            </span>
          )}
          {t.priority === "HIGH" && <span style={{ color: PRIORITY_META.HIGH.color }}>High</span>}
          {t.subtasks.length > 0 && (
            <span>
              {t.subtasks.filter((s) => s.done).length}/{t.subtasks.length} steps
            </span>
          )}
          {t.completedAt && t.assignment?.completedById && <span>Done by {t.assignment.completedById === data.me ? "you" : (nameOf(t.assignment.completedById) ?? "someone")}</span>}
          {!t.completedAt && t.assignment?.createdById && t.assignment.createdById !== data.item.ownerId && <span>Added by {t.assignment.createdById === data.me ? "you" : (nameOf(t.assignment.createdById) ?? "a member")}</span>}
        </div>
      </div>
      {canEdit ? (
        <Select
          value={t.assignment?.assigneeId ?? ""}
          onChange={(e) => void patch(t, { assigneeId: e.target.value || null })}
          aria-label={`Assign “${t.title}”`}
          className="h-8 w-[112px] shrink-0 text-[12px]"
        >
          <option value="">Unassigned</option>
          {data.people
            .filter((p) => p.role !== "viewer")
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.id === data.me ? "Me" : p.name}
              </option>
            ))}
        </Select>
      ) : (
        t.assignment?.assignee && <span className="shrink-0 text-[12px] text-fg-2">{t.assignment.assignee.name}</span>
      )}
      {canEdit && (
        <Button size="icon-sm" variant="ghost" aria-label={`Delete “${t.title}”`} onClick={() => void remove(t)}>
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      )}
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-[760px]">
      <Link href="/shared" className="mb-2 inline-flex items-center gap-1 text-[13px] text-fg-2 hover:text-fg">
        <ArrowLeft className="h-3.5 w-3.5" /> Shared
      </Link>
      <PageHeader
        title={data.item.name}
        description={`${ROLE[data.item.role]}${data.item.team ? ` · shared with ${data.item.team.name}` : ""} · ${open.length} open`}
        actions={
          <>
            <button type="button" onClick={() => setPeopleOpen(true)} className="flex items-center -space-x-1.5" aria-label="People in this list">
              {data.people.slice(0, 4).map((p) => (
                <span key={p.id} className="rounded-full ring-2 ring-bg">
                  <Avatar name={p.name} url={p.avatarUrl} size={28} />
                </span>
              ))}
            </button>
            <Button variant="outline" onClick={() => setPeopleOpen(true)}>
              {data.item.role === "owner" ? <UserPlus className="h-4 w-4" /> : <Users className="h-4 w-4" />} {data.item.role === "owner" ? "Invite" : "People"}
            </Button>
          </>
        }
      >
        <div className="flex gap-2">
          {(["all", "mine"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={cn("h-8 rounded-lg px-3 text-[13px] font-medium", filter === f ? "bg-primary-soft text-primary" : "text-fg-2 hover:bg-surface-2")}
            >
              {f === "all" ? "All tasks" : "Assigned to me"}
            </button>
          ))}
        </div>
      </PageHeader>

      {canEdit && (
        <form
          className="mb-3 flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a task to this list…" maxLength={300} className="w-full min-w-0 sm:flex-1" aria-label="New task" />
          <div className="flex gap-2">
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" className="min-w-0 flex-1 sm:w-[150px] sm:flex-none" />
            <Select value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Assign to" className="w-[120px]">
              <option value="">Anyone</option>
              {data.people
                .filter((p) => p.role !== "viewer")
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id === data.me ? "Me" : p.name}
                  </option>
                ))}
            </Select>
            <Button type="submit" loading={adding} disabled={!title.trim()}>
              Add
            </Button>
          </div>
        </form>
      )}

      {tasks.length === 0 ? (
        <Card>
          <EmptyState icon={Users} title={filter === "mine" ? "Nothing assigned to you" : "No tasks yet"} description={canEdit ? "Add the first one. Everyone in the list sees it within seconds." : "Tasks show up here as people add them."} />
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {open.length > 0 && <Card className="divide-y divide-line">{open.map(row)}</Card>}
          {done.length > 0 && (
            <div>
              <h2 className="mb-1.5 px-1 text-[13px] font-medium text-fg-3">Done · {done.length}</h2>
              <Card className="divide-y divide-line">{done.map(row)}</Card>
            </div>
          )}
        </div>
      )}

      <Dialog open={peopleOpen} onOpenChange={setPeopleOpen} title="People" description="Everyone here can see this list.">
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            {data.people.map((p) => (
              <div key={p.id} className="flex items-center gap-2.5">
                <Avatar name={p.name} url={p.avatarUrl} />
                <span className="min-w-0 flex-1 truncate text-[14px]">
                  {p.name}
                  {p.id === data.me ? " (you)" : ""}
                  {p.via === "team" && data.item.team ? <span className="text-fg-3"> · via {data.item.team.name}</span> : null}
                </span>
                {data.item.role === "owner" && p.via === "member" ? (
                  <>
                    <Select
                      value={p.role}
                      onChange={(e) =>
                        void api
                          .patch(`${url}/members/${p.id}`, { role: e.target.value })
                          .then(() => mutate())
                          .catch(toastError)
                      }
                      aria-label={`${p.name}'s role`}
                      className="h-8 w-[110px] text-[13px]"
                    >
                      <option value="editor">Can edit</option>
                      <option value="viewer">Can view</option>
                    </Select>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Remove ${p.name}`}
                      onClick={() =>
                        void confirm({ title: `Remove ${p.name}?`, body: "They lose access to this list.", confirmLabel: "Remove", destructive: true }).then(
                          (ok) => {
                            if (ok) void api.delete(`${url}/members/${p.id}`).then(() => mutate()).catch(toastError);
                          },
                        )
                      }
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </>
                ) : (
                  <span className="text-[12px] text-fg-3">{ROLE[p.role]}</span>
                )}
              </div>
            ))}
          </div>
          {data.item.role === "owner" && (
            <section className="flex flex-col gap-2">
              <h3 className="text-[14px] font-semibold">Invite people</h3>
              <InvitePanel endpoint={`${url}/invites`} name={data.item.name} invites={data.invites} onChange={() => void mutate()} />
            </section>
          )}
          <Button variant="ghost" className="self-start text-danger" onClick={() => void leave()}>
            {data.item.role === "owner" ? <Trash2 className="h-4 w-4" /> : <LogOut className="h-4 w-4" />} {data.item.role === "owner" ? "Stop sharing" : "Leave list"}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
