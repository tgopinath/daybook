import { z } from "zod";
import { db } from "@/lib/db";
import { ApiError, body, route } from "@/lib/api";
import { requireList } from "@/lib/collab";
import { roleSchema } from "../../../_lib";

export const dynamic = "force-dynamic";

/** PATCH { role } (owner) → change a member's role. */
export const PATCH = route<{ id: string; userId: string }>(async ({ req, user, params }) => {
  const { list } = await requireList(user.id, params.id, "owner");
  const { role } = await body(req, z.object({ role: roleSchema }));
  const r = await db.sharedListMember.updateMany({ where: { listId: list.id, userId: params.userId }, data: { role } });
  if (!r.count) throw new ApiError(404, "Member not found");
  return { ok: true };
});

/** DELETE (owner, or yourself) → removes someone from the list. */
export const DELETE = route<{ id: string; userId: string }>(async ({ user, params }) => {
  const { list, role } = await requireList(user.id, params.id);
  if (role !== "owner" && params.userId !== user.id) throw new ApiError(403, "Only the list owner can remove people");
  await db.sharedListMember.deleteMany({ where: { listId: list.id, userId: params.userId } });
  return { ok: true };
});
