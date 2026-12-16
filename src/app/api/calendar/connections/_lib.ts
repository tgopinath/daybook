import "server-only";
import { encrypt } from "@/lib/crypto";
import { CS_CALLBACK_PATH } from "@/lib/calendar-sync/providers";

export function csRedirectUri(req: { headers: Headers; nextUrl: URL }) {
  const base = process.env.APP_URL?.replace(/\/+$/, "");
  if (base) return base + CS_CALLBACK_PATH;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
  return `${proto}://${host}${CS_CALLBACK_PATH}`;
}

/** Refresh tokens are stored encrypted, so VAULT_ENCRYPTION_KEY must be set. */
export function encryptionReady() {
  try {
    encrypt("check");
    return true;
  } catch {
    return false;
  }
}
