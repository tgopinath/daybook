import { z } from "zod";

export const taskInput = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  description: z.string().max(5000).nullable().optional(),
  // yyyy-mm-dd; stored as UTC midnight like other date-only due dates
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH"]).optional(),
  done: z.boolean().optional(),
  assigneeId: z.string().min(1).max(40).nullable().optional(),
});

export function dueDate(v: string | null | undefined) {
  if (v === undefined) return undefined;
  if (v === null) return null;
  return new Date(`${v}T00:00:00.000Z`);
}
