import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { isDemoEmail } from "@/lib/demo-mode";
import { ApiError } from "@/lib/api";
import { mailConfigured, sendMail } from "@/lib/mailer";
import { appOrigin, revealToken } from "@/lib/share-links";
import { inviteState, type MemberRole } from "@/lib/collab";

export const roleSchema = z.enum(["editor", "viewer"]);
export const inviteSchema = z.object({ role: roleSchema.default("editor"), email: z.string().trim().email().max(200).optional().or(z.literal("")), maxUses: z.number().int().min(1).max(50).optional() });

/** Sharing with other accounts makes no sense for sample accounts. */
export function assertNotDemo(user: { email: string }) {
  if (isDemoEmail(user.email)) throw new ApiError(403, "Sharing with other people isn't available in the demo.");
}

type InviteRow = { id: string; role: string; email: string | null; tokenEnc: string; expiresAt: Date; revokedAt: Date | null; uses: number; maxUses: number; createdAt: Date };

export function serializeInvite(req: Request, i: InviteRow) {
  const token = revealToken(i.tokenEnc);
  return {
    id: i.id,
    role: i.role as MemberRole,
    email: i.email,
    url: token ? `${appOrigin(req)}/invite/${token}` : null,
    state: inviteState(i),
    uses: i.uses,
    maxUses: i.maxUses,
    expiresAt: i.expiresAt,
    createdAt: i.createdAt,
  };
}

/** Emails the invite link when email is set up; otherwise the sender copies the link. Never fails the request. */
export async function mailInvite(to: string | null | undefined, from: string, what: string, url: string | null) {
  if (!to || !url || !mailConfigured()) return false;
  try {
    await sendMail({
      to,
      subject: `${from} invited you to “${what}” on My Diary`,
      text: `${from} invited you to “${what}” on My Diary.\n\nOpen this link to join (it works once and expires in 14 days):\n${url}\n\nIf you weren't expecting this, ignore this email.`,
    });
    return true;
  } catch (err) {
    console.error("[invite] email failed", err);
    return false;
  }
}

export async function activeInvites(where: { listId?: string; teamId?: string }) {
  return db.shareInvite.findMany({ where: { ...where, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" }, take: 20 });
}
