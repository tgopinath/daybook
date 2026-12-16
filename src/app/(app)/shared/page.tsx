"use client";
import Link from "next/link";
import { useState } from "react";
import { ChevronRight, Plus, Users, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, PageHeader, SkeletonList, Badge } from "@/components/ui/misc";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Field } from "@/components/ui/input";
import { toast, toastError } from "@/components/ui/toast";
import { api, useApi } from "@/lib/client";
import { useRouter } from "next/navigation";
import { TeamDialog } from "@/components/collab/team-dialog";

type ListItem = { id: string; name: string; color: string; role: "owner" | "editor" | "viewer"; owner: { id: string; name: string }; team: { id: string; name: string } | null; members: number; open: number };
type Lists = { available: boolean; reason?: string; items: ListItem[] };
type TeamItem = { id: string; name: string; role: string; owner: { name: string }; members: number; lists: number };
type Teams = { available: boolean; reason?: string; items: TeamItem[] };

const ROLE_LABEL = { owner: "Owner", editor: "Can edit", viewer: "Can view" } as const;

/** Shared: lists other people can edit with you, and the teams you share them with. */
export default function SharedPage() {
  const lists = useApi<Lists>("/api/shared-lists", { refreshInterval: 60_000 });
  const teams = useApi<Teams>("/api/teams");
  const [shareOpen, setShareOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState<string | "new" | null>(null);
  const unavailable = (lists.data && !lists.data.available && lists.data.reason) || (teams.data && !teams.data.available && teams.data.reason);

  return (
    <div className="mx-auto w-full max-w-[860px]">
      <PageHeader
        title="Shared"
        description="Lists you edit together with family, friends or a team. Everyone signs in with their own account."
        actions={
          !unavailable && (
            <>
              <Button variant="outline" onClick={() => setTeamOpen("new")}>
                <UsersRound className="h-4 w-4" /> New team
              </Button>
              <Button onClick={() => setShareOpen(true)}>
                <Plus className="h-4 w-4" /> Share a list
              </Button>
            </>
          )
        }
      />
      {unavailable ? (
        <Card className="p-5 text-[14px] text-fg-2">{unavailable}</Card>
      ) : (
        <div className="flex flex-col gap-8">
          <section>
            <h2 className="mb-2 text-[15px] font-semibold">Shared lists</h2>
            {!lists.data ? (
              <SkeletonList rows={3} />
            ) : lists.data.items.length === 0 ? (
              <Card>
                <EmptyState
                  icon={Users}
                  title="No shared lists yet"
                  description="Share one of your projects and invite people. They can add, assign and tick off tasks with you."
                  action={<Button onClick={() => setShareOpen(true)}>Share a list</Button>}
                />
              </Card>
            ) : (
              <Card className="divide-y divide-line">
                {lists.data.items.map((l) => (
                  <Link key={l.id} href={`/shared/${l.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: l.color }} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium">{l.name}</span>
                      <span className="block truncate text-[12px] text-fg-3">
                        {l.role === "owner" ? "Yours" : `From ${l.owner.name}`}
                        {l.team ? ` · ${l.team.name}` : ""} · {l.open} open
                      </span>
                    </span>
                    <Badge tone={l.role === "owner" ? "primary" : "neutral"}>{ROLE_LABEL[l.role]}</Badge>
                    <ChevronRight className="h-4 w-4 shrink-0 text-fg-3" />
                  </Link>
                ))}
              </Card>
            )}
          </section>
          <section>
            <h2 className="mb-2 text-[15px] font-semibold">Teams</h2>
            {!teams.data ? (
              <SkeletonList rows={2} />
            ) : teams.data.items.length === 0 ? (
              <Card className="p-4 text-[14px] text-fg-2">
                A team is a group of people you share lists with in one go, like your household or a project crew.
              </Card>
            ) : (
              <Card className="divide-y divide-line">
                {teams.data.items.map((t) => (
                  <button key={t.id} type="button" onClick={() => setTeamOpen(t.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2">
                    <UsersRound className="h-4 w-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium">{t.name}</span>
                      <span className="block truncate text-[12px] text-fg-3">
                        {t.members} {t.members === 1 ? "person" : "people"} · {t.lists} {t.lists === 1 ? "list" : "lists"}
                        {t.role !== "owner" ? ` · ${t.owner.name}'s team` : ""}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-fg-3" />
                  </button>
                ))}
              </Card>
            )}
          </section>
        </div>
      )}
      <ShareProjectDialog open={shareOpen} onOpenChange={setShareOpen} teams={(teams.data?.items ?? []).filter((t) => t.role !== "viewer")} />
      <TeamDialog
        teamId={teamOpen}
        onClose={() => {
          setTeamOpen(null);
          void teams.mutate();
          void lists.mutate();
        }}
      />
    </div>
  );
}

function ShareProjectDialog({ open, onOpenChange, teams }: { open: boolean; onOpenChange: (o: boolean) => void; teams: TeamItem[] }) {
  const projects = useApi<{ items: { id: string; name: string }[] }>(open ? "/api/projects" : null).data?.items ?? [];
  const [projectId, setProjectId] = useState("");
  const [newName, setNewName] = useState("");
  const [teamId, setTeamId] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function submit() {
    setBusy(true);
    try {
      let pid = projectId;
      if (!pid) {
        if (!newName.trim()) throw new Error("Pick a project or name a new list");
        pid = (await api.post<{ item: { id: string } }>("/api/projects", { name: newName.trim() })).item.id;
      }
      const { item } = await api.post<{ item: { id: string } }>("/api/shared-lists", { projectId: pid, teamId: teamId || null });
      toast.success("List shared. Now invite people.");
      onOpenChange(false);
      router.push(`/shared/${item.id}`);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Share a list"
      description="Pick one of your projects. Its tasks stay yours; the people you invite can work on them too."
      footer={
        <Button loading={busy} onClick={() => void submit()}>
          Share
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Project">
          <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">New list…</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        {!projectId && (
          <Field label="Name">
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Groceries, Trip to Ooty" maxLength={80} />
          </Field>
        )}
        {teams.length > 0 && (
          <Field label="Share with a team (optional)" hint="Everyone in the team can open the list.">
            <Select value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              <option value="">No team, I'll invite people</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
    </Dialog>
  );
}
