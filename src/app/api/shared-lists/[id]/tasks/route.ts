import { z } from "zod";
import { body, route } from "@/lib/api";
import { createSharedTask, requireList, sharedTasks } from "@/lib/collab";
import { notify } from "@/lib/notify";
import { dueDate, taskInput } from "./_schema";

export const dynamic = "force-dynamic";

export const GET = route<{ id: string }>(async ({ user, params }) => {
  const { list } = await requireList(user.id, params.id);
  return { items: await sharedTasks(list) };
});

/** POST { title, dueDate?, priority?, assigneeId?, description? } → adds a task to the shared list. */
export const POST = route<{ id: string }>(async ({ req, user, params }) => {
  const input = await body(req, taskInput.extend({ title: z.string().trim().min(1).max(300) }));
  const { list, task } = await createSharedTask(user.id, params.id, { ...input, dueDate: dueDate(input.dueDate) });
  if (input.assigneeId && input.assigneeId !== user.id) {
    await notify(input.assigneeId, { type: "SYSTEM", title: `${user.name} assigned you “${task.title}”`, body: list.project.name, link: `/shared/${list.id}`, sourceId: task.id }).catch(() => {});
  }
  return { item: task };
});
