import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isDemoEmail } from "@/lib/demo-mode";
import { CS_COOKIE, CS_COOKIE_PATH, csAuthorizationUrl, isProviderId, newCsAttempt, providerConfig } from "@/lib/calendar-sync/providers";
import { csRedirectUri, encryptionReady } from "../_lib";

export const dynamic = "force-dynamic";

function back(req: NextRequest, cs: string) {
  const res = NextResponse.redirect(new URL(`/calendar?cs=${encodeURIComponent(cs)}`, req.url), 303);
  res.headers.set("cache-control", "no-store");
  return res;
}

/** GET /api/calendar/connections/connect?provider=google|microsoft → the provider's consent page. */
export async function GET(req: NextRequest) {
  const provider = req.nextUrl.searchParams.get("provider");
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login?next=/calendar", req.url), 303);
  if (!isProviderId(provider)) return back(req, "error");
  if (isDemoEmail(user.email)) return back(req, "demo");
  const cfg = providerConfig(provider);
  if (!cfg) return back(req, "not_configured");
  if (!encryptionReady()) return back(req, "no_encryption");
  const attempt = newCsAttempt(user.id, provider);
  const res = NextResponse.redirect(csAuthorizationUrl(provider, attempt, cfg, csRedirectUri(req), user.email), 303);
  res.cookies.set(CS_COOKIE, Buffer.from(JSON.stringify(attempt)).toString("base64url"), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: CS_COOKIE_PATH,
    maxAge: 600,
  });
  res.headers.set("cache-control", "no-store");
  return res;
}
