import { ApiError, notFound, route } from "@/lib/api";
import { throttle } from "@/lib/auth";
import { acceptInvite, previewInvite } from "@/lib/collab";
import { assertNotDemo } from "../../../shared-lists/_lib";

export const dynamic = "force-dynamic";

function limit(userId: string) {
  if (!throttle(`invite:${userId}`, 30)) throw new ApiError(429, "Too many tries. Wait a few minutes.");
}

/** GET → what the invite is for (signed-in users only). */
export const GET = route<{ token: string }>(async ({ user, params }) => {
  limit(user.id);
  const p = await previewInvite(params.token);
  if (!p) throw notFound("Invite");
  return { item: p };
});

/** POST → accept: join the list or team. */
export const POST = route<{ token: string }>(async ({ user, params }) => {
  assertNotDemo(user);
  limit(user.id);
  return { item: await acceptInvite(user.id, params.token) };
});
