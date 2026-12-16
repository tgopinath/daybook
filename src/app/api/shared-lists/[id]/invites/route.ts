import { body, route } from "@/lib/api";
import { createInvite, requireList } from "@/lib/collab";
import { assertNotDemo, inviteSchema, mailInvite, serializeInvite } from "../../_lib";

export const dynamic = "force-dynamic";

/** POST { role, email?, maxUses? } (owner) → a join link; emailed too when email is set up. */
export const POST = route<{ id: string }>(async ({ req, user, params }) => {
  assertNotDemo(user);
  const { list } = await requireList(user.id, params.id, "owner");
  const input = await body(req, inviteSchema);
  const { invite } = await createInvite(user.id, { kind: "list", listId: list.id }, { role: input.role ?? "editor", email: input.email || null, maxUses: input.maxUses });
  const item = serializeInvite(req, invite);
  const emailed = await mailInvite(invite.email, user.name, list.project.name, item.url);
  return { item, emailed };
});
