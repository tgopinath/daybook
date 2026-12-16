import { z } from "zod";
import { body, route } from "@/lib/api";
import { accessibleLists, COLLAB_NEEDS_MIGRATION, isMissingCollabTable, shareProject } from "@/lib/collab";
import { assertNotDemo } from "./_lib";

export const dynamic = "force-dynamic";

/** GET /api/shared-lists → { available, items } every shared list you own or belong to. */
export const GET = route(async ({ user }) => {
  try {
    return { available: true, items: await accessibleLists(user.id) };
  } catch (err) {
    if (isMissingCollabTable(err) || (err as { status?: number }).status === 503) return { available: false, reason: COLLAB_NEEDS_MIGRATION, items: [] };
    throw err;
  }
});

/** POST { projectId, teamId? } → shares one of your projects (idempotent). */
export const POST = route(async ({ req, user }) => {
  assertNotDemo(user);
  const input = await body(req, z.object({ projectId: z.string().min(1).max(40), teamId: z.string().min(1).max(40).nullable().optional() }));
  const list = await shareProject(user.id, input.projectId, input.teamId);
  return { item: { id: list.id } };
});
