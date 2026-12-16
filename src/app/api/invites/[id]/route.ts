import { db } from "@/lib/db";
import { notFound, route } from "@/lib/api";
import { requireList, requireTeam, withCollab } from "@/lib/collab";

export const dynamic = "force-dynamic";

/** DELETE → cancels an invite link (owner of the list / team only). */
export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const inv = await withCollab(() => db.shareInvite.findUnique({ where: { id: params.id } }));
  if (!inv) throw notFound("Invite");
  if (inv.listId) await requireList(user.id, inv.listId, "owner");
  else if (inv.teamId) await requireTeam(user.id, inv.teamId, "owner");
  else throw notFound("Invite");
  await db.shareInvite.update({ where: { id: inv.id }, data: { revokedAt: new Date() } });
  return { ok: true };
});
