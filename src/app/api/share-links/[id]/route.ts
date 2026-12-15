import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { notFound, route, tzOf } from "@/lib/api";
import { buildListSnapshot } from "@/lib/list-snapshot";
import { withShareTable } from "@/lib/share-links";
import { serializeShare } from "../_lib";

async function owned(userId: string, id: string) {
  const row = await withShareTable(() => db.shareLink.findFirst({ where: { id, userId, kind: "list" } }));
  if (!row) throw notFound("Share link");
  return row;
}

/** PATCH → takes a fresh snapshot; the link stays the same. */
export const PATCH = route<{ id: string }>(async ({ req, user, params }) => {
  const row = await owned(user.id, params.id);
  const snap = await buildListSnapshot(user, row.scope ?? "view:all", tzOf(req));
  const updated = await db.shareLink.update({
    where: { id: row.id },
    data: { title: snap.title, snapshot: snap as unknown as Prisma.InputJsonValue, snapshotAt: new Date() },
  });
  return { item: serializeShare(req, updated) };
});

/** DELETE → stops sharing; the link shows "no longer shared". */
export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  const row = await owned(user.id, params.id);
  await db.shareLink.delete({ where: { id: row.id } });
  return { ok: true };
});
