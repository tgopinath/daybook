import { z } from "zod";
import { db } from "@/lib/db";
import { ApiError, body, route } from "@/lib/api";
import { COLLAB_NEEDS_MIGRATION, isMissingCollabTable, withCollab } from "@/lib/collab";
import { assertNotDemo } from "../shared-lists/_lib";

export const dynamic = "force-dynamic";
const MAX_TEAMS = 20;

/** GET /api/teams → teams you own or belong to. */
export const GET = route(async ({ user }) => {
  try {
    const teams = await db.team.findMany({
      where: { OR: [{ ownerId: user.id }, { members: { some: { userId: user.id } } }] },
      include: { owner: { select: { id: true, name: true } }, members: { select: { userId: true, role: true } }, _count: { select: { lists: true } } },
      orderBy: { createdAt: "asc" },
    });
    return {
      available: true,
      items: teams.map((t) => ({
        id: t.id,
        name: t.name,
        owner: t.owner,
        role: t.ownerId === user.id ? "owner" : (t.members.find((m) => m.userId === user.id)?.role ?? "viewer"),
        members: t.members.length + 1,
        lists: t._count.lists,
      })),
    };
  } catch (err) {
    if (isMissingCollabTable(err)) return { available: false, reason: COLLAB_NEEDS_MIGRATION, items: [] };
    throw err;
  }
});

/** POST { name } → a new team you own. */
export const POST = route(async ({ req, user }) => {
  assertNotDemo(user);
  const { name } = await body(req, z.object({ name: z.string().trim().min(1).max(60) }));
  const count = await withCollab(() => db.team.count({ where: { ownerId: user.id } }));
  if (count >= MAX_TEAMS) throw new ApiError(400, `You can own up to ${MAX_TEAMS} teams.`);
  const team = await db.team.create({ data: { ownerId: user.id, name } });
  return { item: { id: team.id, name: team.name } };
});
