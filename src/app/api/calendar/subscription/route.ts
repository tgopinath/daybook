import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { appOrigin, isMissingTable, NEEDS_MIGRATION, newToken, revealToken, withShareTable } from "@/lib/share-links";

export const dynamic = "force-dynamic";

const feedUrl = (req: Request, token: string) => `${appOrigin(req)}/api/ics/${token}.ics`;

/** GET → { available, url, createdAt } for the person's calendar feed (url null when there's none). */
export const GET = route(async ({ req, user }) => {
  try {
    const link = await db.shareLink.findFirst({ where: { userId: user.id, kind: "ics" }, orderBy: { createdAt: "desc" } });
    const token = link && revealToken(link.tokenEnc);
    return { available: true, url: token ? feedUrl(req, token) : null, createdAt: link?.createdAt ?? null, lastUsedAt: link?.lastUsedAt ?? null };
  } catch (err) {
    if (isMissingTable(err)) return { available: false, reason: NEEDS_MIGRATION, url: null };
    throw err;
  }
});

/** POST → makes a new feed link, replacing (and switching off) any old one. */
export const POST = route(async ({ req, user }) => {
  const t = newToken();
  const link = await withShareTable(() =>
    db.$transaction(async (tx) => {
      await tx.shareLink.deleteMany({ where: { userId: user.id, kind: "ics" } });
      return tx.shareLink.create({ data: { userId: user.id, kind: "ics", title: "Calendar", tokenHash: t.tokenHash, tokenEnc: t.tokenEnc } });
    }),
  );
  return { available: true, url: feedUrl(req, t.token), createdAt: link.createdAt, lastUsedAt: null };
});

/** DELETE → turns the feed off; calendars subscribed to it stop updating. */
export const DELETE = route(async ({ user }) => {
  await withShareTable(() => db.shareLink.deleteMany({ where: { userId: user.id, kind: "ics" } }));
  return { ok: true };
});
