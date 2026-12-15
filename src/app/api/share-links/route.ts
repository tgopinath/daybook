import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ApiError, body, route, tzOf } from "@/lib/api";
import { buildListSnapshot, isListScope } from "@/lib/list-snapshot";
import { isMissingTable, NEEDS_MIGRATION, newToken, withShareTable } from "@/lib/share-links";
import { serializeShare } from "./_lib";

export const dynamic = "force-dynamic";
const MAX_LINKS = 20;

/** GET /api/share-links → { available, items } read-only list links. */
export const GET = route(async ({ req, user }) => {
  try {
    const rows = await db.shareLink.findMany({ where: { userId: user.id, kind: "list" }, orderBy: { createdAt: "desc" } });
    return { available: true, items: rows.map((r) => serializeShare(req, r)) };
  } catch (err) {
    if (isMissingTable(err)) return { available: false, reason: NEEDS_MIGRATION, items: [] };
    throw err;
  }
});

/** POST { scope } → takes a snapshot of the list and returns a link to it. */
export const POST = route(async ({ req, user }) => {
  const { scope } = await body(req, z.object({ scope: z.string().max(80).refine(isListScope, "is not a list") }));
  const count = await withShareTable(() => db.shareLink.count({ where: { userId: user.id, kind: "list" } }));
  if (count >= MAX_LINKS) throw new ApiError(400, `You can have up to ${MAX_LINKS} share links. Stop sharing one first.`);
  const snap = await buildListSnapshot(user, scope, tzOf(req));
  const t = newToken();
  const row = await withShareTable(() =>
    db.shareLink.create({
      data: { userId: user.id, kind: "list", scope, title: snap.title, tokenHash: t.tokenHash, tokenEnc: t.tokenEnc, snapshot: snap as unknown as Prisma.InputJsonValue, snapshotAt: new Date() },
    }),
  );
  return { item: serializeShare(req, row) };
});
