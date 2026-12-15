import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { calendarIcs, icsResponse, userTz } from "@/lib/calendar-ics";
import { hashToken, isMissingTable, looksLikeToken } from "@/lib/share-links";

export const dynamic = "force-dynamic";

/**
 * GET /api/ics/<token>.ics — public calendar feed for Google Calendar, Outlook and
 * Apple Calendar subscriptions. The secret token in the path is the only key, so
 * this route skips the session check on purpose. Read-only; events only.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token: raw } = await ctx.params;
  const token = raw.replace(/\.ics$/i, "");
  const gone = () => new NextResponse("Not found", { status: 404, headers: { "x-robots-tag": "noindex" } });
  if (!looksLikeToken(token)) return gone();
  try {
    const link = await db.shareLink.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!link || link.kind !== "ics") return gone();
    // Calendar apps poll every few hours; note the last fetch at most once an hour.
    if (!link.lastUsedAt || Date.now() - link.lastUsedAt.getTime() > 3600_000) {
      await db.shareLink.update({ where: { id: link.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
    }
    const tz = await userTz(link.userId);
    return icsResponse(await calendarIcs(link.userId, tz, req.nextUrl.hostname));
  } catch (err) {
    if (isMissingTable(err)) return gone();
    console.error(err);
    return new NextResponse("Something went wrong", { status: 500 });
  }
}
