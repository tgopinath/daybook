import { body, route } from "@/lib/api";
import { createInvite, requireTeam } from "@/lib/collab";
import { assertNotDemo, inviteSchema, mailInvite, serializeInvite } from "../../../shared-lists/_lib";

export const dynamic = "force-dynamic";

export const POST = route<{ id: string }>(async ({ req, user, params }) => {
  assertNotDemo(user);
  const { team } = await requireTeam(user.id, params.id, "owner");
  const input = await body(req, inviteSchema);
  const { invite } = await createInvite(user.id, { kind: "team", teamId: team.id }, { role: input.role ?? "editor", email: input.email || null, maxUses: input.maxUses });
  const item = serializeInvite(req, invite);
  const emailed = await mailInvite(invite.email, user.name, team.name, item.url);
  return { item, emailed };
});
