import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ApiError, body, route, tzOf } from "@/lib/api";
import { getTask, serializeTask, syncTaskReminder } from "@/lib/tasks";
import { resolveCategory } from "@/lib/ai/records";
import { leadReminderAt, templateByKey } from "@/lib/life-admin";
import { monthsRule } from "@/lib/recurrence";
import { zonedToUtc } from "@/lib/time";
import { AMOUNT_LIMIT } from "@/lib/money";
import { assertAllowed, categorySchema, fieldsSchema, sealFields } from "@/app/api/vault/_lib";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use yyyy-MM-dd");

const schema = z.object({
  key: z.string().min(1).max(40),
  title: z.string().trim().min(1, "Give the task a title").max(300),
  dueDate: day,
  amount: z.number().int().min(1).max(AMOUNT_LIMIT).nullable().optional(),
  repeat: z.enum(["NONE", "MONTHLY", "YEARLY"]),
  everyMonths: z.number().int().min(1).max(24).nullable().optional(),
  leadDays: z.number().int().min(0).max(90),
  vault: z
    .discriminatedUnion("mode", [
      z.object({ mode: z.literal("none") }),
      z.object({ mode: z.literal("link"), id: z.string().min(1).max(64) }),
      z.object({ mode: z.literal("create"), category: categorySchema, title: z.string().trim().min(1, "Name the vault entry").max(120), fields: fieldsSchema }),
    ])
    .default({ mode: "none" }),
});

/**
 * POST /api/tasks/templates — add a life-admin task from a template, with its
 * repeat, lead-time reminder, amount and (optionally) a vault entry for the
 * reference number. The vault refuses passwords and card numbers as usual.
 */
export const POST = route(async ({ req, user }) => {
  const tz = tzOf(req);
  const input = await body(req, schema);
  const tpl = templateByKey(input.key);
  if (!tpl) throw new ApiError(400, "Unknown template");
  const vault: z.output<typeof schema>["vault"] = input.vault ?? { mode: "none" };
  if (vault.mode === "create" && !tpl.vault) throw new ApiError(400, "This template doesn't keep anything in the vault");

  let vaultItemId: string | null = null;
  if (vault.mode === "link") {
    const v = await db.vaultItem.findFirst({ where: { id: vault.id, userId: user.id, deletedAt: null }, select: { id: true } });
    if (!v) throw new ApiError(400, "Vault entry not found");
    vaultItemId = v.id;
  }
  const vaultCreate = vault.mode === "create" ? { ...vault, fields: vault.fields.filter((f) => f.value.trim()) } : null;
  if (vaultCreate) {
    if (!vaultCreate.fields.length) throw new ApiError(400, "Fill in at least one vault field, or choose not to save one");
    assertAllowed(vaultCreate.title, vaultCreate.fields);
  }

  const recurrence = input.repeat === "MONTHLY" && input.everyMonths === 12 ? "YEARLY" : input.repeat;
  const recurrenceRule = recurrence === "MONTHLY" ? monthsRule(input.everyMonths ?? 1) : null;
  const categoryId = await resolveCategory(user.id, tpl.category);
  const settings = await db.userSettings.findUnique({ where: { userId: user.id }, select: { defaultPriority: true } });
  const first = await db.task.findFirst({ where: { userId: user.id }, orderBy: { sortOrder: "asc" }, select: { sortOrder: true } });

  const created = await db.$transaction(async (tx) => {
    if (vaultCreate) {
      const v = await tx.vaultItem.create({
        data: { userId: user.id, category: vaultCreate.category, title: vaultCreate.title, fieldsEnc: sealFields(vaultCreate.fields) },
        select: { id: true },
      });
      vaultItemId = v.id;
    }
    const data: Prisma.TaskUncheckedCreateInput = {
      userId: user.id,
      title: input.title,
      description: tpl.hint,
      dueDate: zonedToDayEnd(input.dueDate, tz),
      priority: settings?.defaultPriority ?? "MEDIUM",
      categoryId,
      recurrence,
      recurrenceRule,
      reminderAt: leadReminderAt(input.dueDate, input.leadDays, tz),
      amount: input.amount ?? null,
      templateKey: tpl.key,
      vaultItemId,
      sortOrder: (first?.sortOrder ?? 0) - 1,
    };
    return tx.task.create({ data });
  });
  await syncTaskReminder(created);
  return { item: serializeTask(await getTask(user.id, created.id)), vaultCreated: !!vaultCreate };
});

/** A day-only due date is stored at 23:59 in the user's timezone, like the task dialog does. */
function zonedToDayEnd(dayKey: string, tz: string) {
  const out = zonedToUtc(dayKey, "23:59", tz);
  if (Number.isNaN(out.getTime())) throw new ApiError(400, `Invalid date: ${dayKey}`);
  return out;
}
