import { body, route } from "@/lib/api";
import { deleteSharedTask, updateSharedTask } from "@/lib/collab";
import { notify } from "@/lib/notify";
import { dueDate, taskInput } from "../_schema";

export const dynamic = "force-dynamic";

export const PATCH = route<{ id: string; taskId: string }>(async ({ req, user, params }) => {
  const input = await body(req, taskInput);
  const { list, task, assignedNow } = await updateSharedTask(user.id, params.id, params.taskId, { ...input, dueDate: dueDate(input.dueDate) });
  if (assignedNow && input.assigneeId && input.assigneeId !== user.id) {
    await notify(input.assigneeId, { type: "SYSTEM", title: `${user.name} assigned you “${task.title}”`, body: list.project.name, link: `/shared/${list.id}`, sourceId: task.id }).catch(() => {});
  }
  return { item: task };
});

export const DELETE = route<{ id: string; taskId: string }>(async ({ user, params }) => {
  await deleteSharedTask(user.id, params.id, params.taskId);
  return { ok: true };
});
