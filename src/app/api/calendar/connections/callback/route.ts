import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "crypto";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { encrypt } from "@/lib/crypto";
import { CS_NEEDS_MIGRATION, isMissingSyncTable, syncConnection } from "@/lib/calendar-sync/engine";
import { CS_COOKIE, CS_COOKIE_PATH, CalendarSyncError, exchangeCsCode, isProviderId, providerConfig, type CsAttempt } from "@/lib/calendar-sync/providers";
import { csRedirectUri } from "../_lib";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function readAttempt(raw: string | undefined): CsAttempt | null {
  if (!raw) return null;
  try {
    const a = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as CsAttempt;
    return typeof a.state === "string" && typeof a.verifier === "string" && typeof a.userId === "string" && isProviderId(a.provider) ? a : null;
  } catch {
    return null;
  }
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The provider sends the person back here: exchange the code, store the refresh token encrypted, run a first sync. */
export async function GET(req: NextRequest) {
  const attempt = readAttempt(req.cookies.get(CS_COOKIE)?.value);
  const done = (cs: string) => {
    const res = NextResponse.redirect(new URL(`/calendar?cs=${encodeURIComponent(cs)}`, req.url), 303);
    res.cookies.set(CS_COOKIE, "", { path: CS_COOKIE_PATH, maxAge: 0 });
    res.headers.set("cache-control", "no-store");
    return res;
  };
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login?next=/calendar", req.url), 303);
  const sp = req.nextUrl.searchParams;
  if (sp.get("error")) return done(sp.get("error") === "access_denied" ? "cancelled" : "error");
  const state = sp.get("state");
  const code = sp.get("code");
  if (!attempt || !state || !code || attempt.userId !== user.id) return done("expired");
  if (!same(state, attempt.state)) return done("error");
  const cfg = providerConfig(attempt.provider);
  if (!cfg) return done("not_configured");

  try {
    const t = await exchangeCsCode(attempt.provider, code, attempt.verifier, csRedirectUri(req), cfg);
    const existing = await db.calendarConnection.findUnique({ where: { userId_provider: { userId: user.id, provider: attempt.provider } } });
    const refresh = t.refreshToken ? encrypt(t.refreshToken) : existing?.refreshTokenEnc;
    if (!refresh) return done("no_refresh"); // Google only sends one with prompt=consent; we always ask for it
    const data = { refreshTokenEnc: refresh, accessTokenEnc: encrypt(t.accessToken), accessExpires: t.expiresAt, accountEmail: t.email, lastError: null };
    const conn = await db.calendarConnection.upsert({
      where: { userId_provider: { userId: user.id, provider: attempt.provider } },
      update: data,
      create: { userId: user.id, provider: attempt.provider, ...data },
    });
    const r = await syncConnection(conn);
    return done(r.ok ? "connected" : "connected_sync_failed");
  } catch (err) {
    if (isMissingSyncTable(err)) {
      console.error("[calendar-sync]", CS_NEEDS_MIGRATION);
      return done("needs_migration");
    }
    console.error("[calendar-sync] connect failed", err instanceof CalendarSyncError ? err.message : err);
    return done(err instanceof CalendarSyncError && err.status === 403 ? "denied" : "error");
  }
}
