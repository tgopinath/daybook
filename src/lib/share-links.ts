import "server-only";
import { createHash, randomBytes } from "crypto";
import { Prisma } from "@prisma/client";
import { ApiError } from "./api";
import { decrypt, encrypt } from "./crypto";

/**
 * Secret links that work without signing in: the calendar feed (kind "ics") and
 * read-only list snapshots (kind "list"). Tokens carry 256 bits of randomness; the
 * database keeps a SHA-256 for lookups and an AES-GCM copy so the owner can copy
 * the link again. The ShareLink table comes from a pending migration
 * (prisma/pending-migrations), so every caller must cope with it missing.
 */

export const NEEDS_MIGRATION = "Not available yet. This needs a database update (see prisma/pending-migrations).";

export function newToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token), tokenEnc: encrypt(token) };
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function revealToken(tokenEnc: string): string | null {
  try {
    return decrypt(tokenEnc);
  } catch {
    return null; // encryption key changed: the owner can make a new link
  }
}

/** Tokens are base64url, 43 characters. Anything else is rejected before touching the database. */
export function looksLikeToken(t: string) {
  return /^[A-Za-z0-9_-]{43}$/.test(t);
}

/** True when the error means the ShareLink table (pending migration) isn't there yet. */
export function isMissingTable(err: unknown) {
  if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2021" || err.code === "P2022")) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /ShareLink/.test(msg) && /does not exist|no such table/i.test(msg);
}

/** Runs a ShareLink query; a missing table becomes a 503 with a plain explanation. */
export async function withShareTable<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (isMissingTable(err)) throw new ApiError(503, NEEDS_MIGRATION);
    throw err;
  }
}

/** Absolute origin for links shown to the owner. */
export function appOrigin(req: Request) {
  const env = process.env.APP_URL?.replace(/\/+$/, "");
  if (env) return env;
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  return `${proto}://${host}`;
}
