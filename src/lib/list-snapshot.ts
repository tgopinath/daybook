import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { ApiError } from "./api";
import { OPEN, smartWhere } from "./tasks";
import { dayKey } from "./time";

/** What a shared list shows. Only titles, due dates, priority and subtasks: never descriptions, notes, tags or attachments. */
export type ListSnapshot = {
  v: 1;
  title: string;
  owner: string;
  tz: string;
  items: { title: string; done: boolean; due: string | null; time: string | null; priority: "HIGH" | "MEDIUM" | "LOW"; subtasks: { title: string; done: boolean }[] }[];
};

export const LIST_SCOPES = ["view:today", "view:upcoming", "view:all"] as const;
const VIEW_TITLES: Record<string, string> = { "view:today": "Today", "view:upcoming": "Upcoming", "view:all": "All open tasks" };
const MAX_ITEMS = 300;
const DONE_DAYS = 14;

export function isListScope(s: string) {
  return (LIST_SCOPES as readonly string[]).includes(s) || /^project:[A-Za-z0-9_-]{1,64}$/.test(s);
}

export async function buildListSnapshot(user: { id: string; name: string }, scope: string, tz: string): Promise<ListSnapshot> {
  const base: Prisma.TaskWhereInput = { userId: user.id, deletedAt: null, archivedAt: null };
  let title: string;
  let where: Prisma.TaskWhereInput;
  const recentDone: Prisma.TaskWhereInput = { status: "COMPLETED", completedAt: { gte: new Date(Date.now() - DONE_DAYS * 86400_000) } };

  if (scope.startsWith("project:")) {
    const project = await db.project.findFirst({ where: { id: scope.slice(8), userId: user.id }, select: { id: true, name: true } });
    if (!project) throw new ApiError(404, "List not found");
    title = project.name;
    where = { ...base, projectId: project.id, OR: [{ status: { in: OPEN } }, recentDone] };
  } else if (scope === "view:all") {
    title = VIEW_TITLES[scope]!;
    where = { ...base, status: { in: OPEN } };
  } else if (scope === "view:today" || scope === "view:upcoming") {
    title = VIEW_TITLES[scope]!;
    where = { ...base, ...smartWhere(scope.slice(5), tz) };
  } else throw new ApiError(400, "Unknown list");

  const tasks = await db.task.findMany({
    where,
    select: { title: true, status: true, dueDate: true, startTime: true, priority: true, subtasks: { select: { title: true, done: true }, orderBy: { sortOrder: "asc" } } },
    orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { startTime: { sort: "asc", nulls: "first" } }, { sortOrder: "asc" }],
    take: MAX_ITEMS,
  });
  return {
    v: 1,
    title,
    owner: user.name.split(" ")[0] || "Someone",
    tz,
    items: tasks.map((t) => ({
      title: t.title,
      done: t.status === "COMPLETED",
      due: t.dueDate ? dayKey(t.dueDate, tz) : null,
      time: t.startTime ?? null,
      priority: t.priority,
      subtasks: t.subtasks,
    })),
  };
}
