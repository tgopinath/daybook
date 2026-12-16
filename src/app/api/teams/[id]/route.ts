import { z } from "zod";
import { db } from "@/lib/db";
import { ApiError, body, route } from "@/lib/api";
import { requireTeam } from "@/lib/collab";
import { activeInvites, serializeInvite } from "../../shared-lists/_lib";

export const dynamic = "force-dynamic";

/** GET → the team, its people, the lists shared with it and (owner) open invites. */
export const GET = route<{ id: string }>(async ({ req, user, params }) => {
  const { team, role } = await requireTeam(user.id, params.id);
  const [owner, members, lists, invites] = await Promise.all([
    db.user.findUnique({ where: { id: team.ownerId }, select: { id: true, name: true, avatarUrl: true } }),
    db.teamMember.findMany({ where: { teamId: team.id }, include: { user: { select: { id: true, name: true, avatarUrl: true } } }, orderBy: { createdAt: "asc" } }),
    db.sharedList.findMany({ where: { teamId: team.id }, include: { project: { select: { name: true, color: true } } } }),
    role === "owner" ? activeInvites({ teamId: team.id }) : Promise.resolve([]),
  ]);
  return {
    item: { id: team.id, name: team.name, role, ownerId: team.ownerId },
    people: [...(owner ? [{ ...owner, role: "owner" }] : []), ...members.map((m) => ({ ...m.user, role: m.role }))],
    lists: lists.map((l) => ({ id: l.id, name: l.project.name, color: l.project.color })),
    invites: invites.map((i) => serializeInvite(req, i)),
    me: user.id,
  };
});

export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
  const { team } = await requireTeam(user.id, params.id, "owner");
  const { name } = await body(req, z.object({ name: z.string().trim().min(1).max(60) }));
  await db.team.update({ where: { id: team.id }, data: { name } });
  return { ok: true };
});

/** DELETE → owner: delete the team (lists shared with it stay, minus the team). Member: leave. */
export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const { team, role } = await requireTeam(user.id, params.id);
  if (role === "owner") await db.team.delete({ where: { id: team.id } });
  else {
    const r = await db.teamMember.deleteMany({ where: { teamId: team.id, userId: user.id } });
    if (!r.count) throw new ApiError(404, "Team not found");
  }
  return { ok: true };
});
