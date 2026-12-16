import { z } from "zod";
import { db } from "@/lib/db";
import { ApiError, body, route } from "@/lib/api";
import { requireTeam } from "@/lib/collab";
import { roleSchema } from "../../../../shared-lists/_lib";

export const dynamic = "force-dynamic";

export const PATCH = route<{ id: string; userId: string }>(async ({ req, user, params }) => {
  const { team } = await requireTeam(user.id, params.id, "owner");
  const { role } = await body(req, z.object({ role: roleSchema }));
  const r = await db.teamMember.updateMany({ where: { teamId: team.id, userId: params.userId }, data: { role } });
  if (!r.count) throw new ApiError(404, "Member not found");
  return { ok: true };
});

export const DELETE = route<{ id: string; userId: string }>(async ({ user, params }) => {
  const { team, role } = await requireTeam(user.id, params.id);
  if (role !== "owner" && params.userId !== user.id) throw new ApiError(403, "Only the team owner can remove people");
  await db.teamMember.deleteMany({ where: { teamId: team.id, userId: params.userId } });
  return { ok: true };
});
