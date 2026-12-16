import { z } from "zod";
import { db } from "@/lib/db";
import { body, route } from "@/lib/api";
import { listPeople, requireList, requireTeam, sharedTasks } from "@/lib/collab";
import { activeInvites, serializeInvite } from "../_lib";

export const dynamic = "force-dynamic";

/** GET → the list, your role, the people in it, its tasks and (for the owner) open invites. */
export const GET = route<{ id: string }>(async ({ req, user, params }) => {
  const { list, role } = await requireList(user.id, params.id);
  const [people, tasks, invites] = await Promise.all([
    listPeople(list),
    sharedTasks(list),
    role === "owner" ? activeInvites({ listId: list.id }) : Promise.resolve([]),
  ]);
  return {
    item: { id: list.id, name: list.project.name, color: list.project.color, projectId: list.projectId, role, team: list.team, ownerId: list.ownerId },
    people,
    tasks,
    invites: invites.map((i) => serializeInvite(req, i)),
    me: user.id,
  };
});

/** PATCH { teamId } (owner) → share with a team, or null to stop sharing with it. */
export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
  const { list } = await requireList(user.id, params.id, "owner");
  const { teamId } = await body(req, z.object({ teamId: z.string().min(1).max(40).nullable() }));
  if (teamId) await requireTeam(user.id, teamId, "editor");
  await db.sharedList.update({ where: { id: list.id }, data: { teamId } });
  return { ok: true };
});

/** DELETE → owner: stop sharing (tasks stay in your project). Member: leave the list. */
export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const { list, role } = await requireList(user.id, params.id);
  if (role === "owner") await db.sharedList.delete({ where: { id: list.id } });
  else {
    const r = await db.sharedListMember.deleteMany({ where: { listId: list.id, userId: user.id } });
    if (!r.count) return Response.json({ error: "You're in this list through a team. Leave the team instead." }, { status: 400 });
  }
  return { ok: true };
});
