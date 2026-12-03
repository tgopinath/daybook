import { z } from "zod";
import { db } from "@/lib/db";
import { ApiError, body, route } from "@/lib/api";
import { getTask, syncTaskReminder } from "@/lib/tasks";

// Optional: the subtasks as currently shown in the edit dialog (may include unsaved edits).
// Without it, the task's saved subtasks are used.
const schema = z.object({
  items: z.array(z.object({ title: z.string().trim().min(1).max(300), done: z.boolean().default(false) })).max(100).optional(),
});

/**
 * Turns every subtask into its own main task. Each new task keeps the parent's due date, priority,
 * category, project, goal, milestone and tags; finished subtasks become completed tasks.
 * The subtasks are then removed from the parent, which stays as it was otherwise.
 */
export const POST = route<{ id: string }>(async ({ req, user, params }) => {
  const input = await body(req, schema).catch(() => ({ items: undefined }));
  const parent = await getTask(user.id, params.id);
  const items = input.items ?? parent.subtasks.map((s) => ({ title: s.title, done: s.done }));
  if (!items.length) throw new ApiError(400, "This task has no subtasks to split");

  const now = new Date();
  const created = await db.$transaction(async (tx) => {
    const out = [];
    for (const [i, s] of items.entries()) {
      out.push(
        await tx.task.create({
          data: {
            userId: user.id,
            title: s.title,
            dueDate: parent.dueDate,
            priority: parent.priority,
            status: s.done ? "COMPLETED" : "NOT_STARTED",
            completedAt: s.done ? now : null,
            categoryId: parent.categoryId,
            projectId: parent.projectId,
            goalId: parent.goalId,
            milestoneId: parent.milestoneId,
            isDemo: parent.isDemo,
            sortOrder: parent.sortOrder + (i + 1) * 0.001,
            tags: { create: parent.tags.map((t) => ({ tagId: t.tagId })) },
          },
        }),
      );
    }
    await tx.subtask.deleteMany({ where: { taskId: parent.id } });
    return out;
  });
  await Promise.all(created.map((t) => syncTaskReminder(t)));
  return { created: created.length };
});
