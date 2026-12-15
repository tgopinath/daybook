import "server-only";
import type { ShareLink } from "@prisma/client";
import { appOrigin, revealToken } from "@/lib/share-links";
import type { ListSnapshot } from "@/lib/list-snapshot";

export function serializeShare(req: Request, l: ShareLink) {
  const token = revealToken(l.tokenEnc);
  const snap = l.snapshot as ListSnapshot | null;
  return {
    id: l.id,
    scope: l.scope,
    title: l.title,
    url: token ? `${appOrigin(req)}/s/${token}` : null,
    snapshotAt: l.snapshotAt,
    count: snap?.items.length ?? 0,
    lastUsedAt: l.lastUsedAt,
    createdAt: l.createdAt,
  };
}
