import "server-only";
import { Prisma, type Priority, type TaskStatus } from "@prisma/client";
import { db } from "./db";
import { ApiError } from "./api";
import { hashToken, looksLikeToken, newToken } from "./share-links";

/**
 * Shared lists and teams.
 *
 * A shared list is one of the owner's projects opened up to other accounts. Its tasks stay owned by
 * the list owner (Task.userId), so they keep appearing in the owner's own views; everyone else works
 * on them through /api/shared-lists, which checks access on every request. Access comes from:
 *   - owning the list                                → owner
 *   - a SharedListMember row                         → editor | viewer
 *   - the list being shared with a team you're in    → your team role (the team owner counts as editor)
 * The tables come from a pending migration (prisma/pending-migrations), so callers cope with them missing.
 */

export const COLLAB_NEEDS_MIGRATION =
  "Shared lists and teams need a database update first (prisma/pending-migrations/20261216090000_teams_calendar_sync).";

const COLLAB_TABLES = /(Team|TeamMember|SharedList|SharedListMember|ShareInvite|TaskAssignment)\b/;

export function isMissingCollabTable(err: unknown) {
  if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2021" || err.code === "P2022")) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return COLLAB_TABLES.test(msg) && /does not exist|no such table/i.test(msg);
}

export async function withCollab<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (isMissingCollabTable(err)) throw new ApiError(503, COLLAB_NEEDS_MIGRATION);
    throw err;
  }
}

// ------------------------------------------------------------------ roles

export type Role = "owner" | "editor" | "viewer";
export type MemberRole = Exclude<Role, "owner">;
const RANK: Record<Role, number> = { viewer: 1, editor: 2, owner: 3 };

export const isMemberRole = (r: unknown): r is MemberRole => r === "editor" || r === "viewer";
export const roleAtLeast = (have: Role | null | undefined, need: Role) => !!have && RANK[have] >= RANK[need];

/** The strongest of several roles (null when there are none). */
export function bestRole(roles: (Role | null | undefined)[]): Role | null {
  let best: Role | null = null;
  for (const r of roles) if (r && (!best || RANK[r] > RANK[best])) best = r;
  return best;
}

// ------------------------------------------------------------------ access

export async function teamRole(userId: string, teamId: string): Promise<Role | null> {
  const team = await db.team.findUnique({ where: { id: teamId }, select: { ownerId: true } });
  if (!team) return null;
  if (team.ownerId === userId) return "owner";
  const m = await db.teamMember.findUnique({ where: { teamId_userId: { teamId, userId } }, select: { role: true } });
  return m && isMemberRole(m.role) ? m.role : null;
}

export async function listRole(userId: string, list: { id: string; ownerId: string; teamId: string | null }): Promise<Role | null> {
  if (list.ownerId === userId) return "owner";
  const member = await db.sharedListMember.findUnique({ where: { listId_userId: { listId: list.id, userId } }, select: { role: true } });
  let viaTeam: Role | null = null;
  if (list.teamId) {
    const t = await teamRole(userId, list.teamId);
    viaTeam = t === "owner" ? "editor" : t;
  }
  return bestRole([member && isMemberRole(member.role) ? member.role : null, viaTeam]);
}

/** The list and the caller's role. Lists you can't open answer 404 so their existence isn't revealed. */
export async function requireList(userId: string, listId: string, need: Role = "viewer") {
  const list = await withCollab(() =>
    db.sharedList.findUnique({ where: { id: listId }, include: { project: { select: { id: true, name: true, color: true } }, team: { select: { id: true, name: true } } } }),
  );
  const role = list ? await listRole(userId, list) : null;
  if (!list || !role) throw new ApiError(404, "Shared list not found");
  if (!roleAtLeast(role, need)) throw new ApiError(403, need === "owner" ? "Only the list owner can do that" : "You can view this list but not change it");
  return { list, role };
}

export async function requireTeam(userId: string, teamId: string, need: Role = "viewer") {
  const team = await withCollab(() => db.team.findUnique({ where: { id: teamId } }));
  const role = team ? await teamRole(userId, teamId) : null;
  if (!team || !role) throw new ApiError(404, "Team not found");
  if (!roleAtLeast(role, need)) throw new ApiError(403, need === "owner" ? "Only the team owner can do that" : "Viewers can't change this team");
  return { team, role };
}

/** Every list the user can open, with their role. */
export async function accessibleLists(userId: string) {
  return withCollab(async () => {
    const teamIds = [
      ...(await db.team.findMany({ where: { ownerId: userId }, select: { id: true } })).map((t) => t.id),
      ...(await db.teamMember.findMany({ where: { userId }, select: { teamId: true } })).map((t) => t.teamId),
    ];
    const lists = await db.sharedList.findMany({
      where: { OR: [{ ownerId: userId }, { members: { some: { userId } } }, ...(teamIds.length ? [{ teamId: { in: teamIds } }] : [])] },
      include: {
        project: { select: { id: true, name: true, color: true } },
        owner: { select: { id: true, name: true } },
        team: { select: { id: true, name: true } },
        _count: { select: { members: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    const out = [];
    for (const l of lists) {
      const role = await listRole(userId, l);
      if (!role) continue;
      const open = await db.task.count({ where: { projectId: l.projectId, userId: l.ownerId, deletedAt: null, archivedAt: null, completedAt: null } });
      out.push({ id: l.id, name: l.project.name, color: l.project.color, role, owner: l.owner, team: l.team, members: l._count.members, open });
    }
    return out;
  });
}

// ------------------------------------------------------------------ sharing

/** Opens one of the owner's projects for sharing (idempotent). */
export async function shareProject(ownerId: string, projectId: string, teamId?: string | null) {
  const project = await db.project.findFirst({ where: { id: projectId, userId: ownerId } });
  if (!project) throw new ApiError(404, "Project not found");
  if (teamId) await requireTeam(ownerId, teamId, "editor");
  return withCollab(() =>
    db.sharedList.upsert({
      where: { projectId },
      update: teamId !== undefined ? { teamId } : {},
      create: { projectId, ownerId, teamId: teamId ?? null },
    }),
  );
}

// ------------------------------------------------------------------ invites

export const INVITE_DAYS = 14;

export type InviteState = "ok" | "expired" | "revoked" | "used";

export function inviteState(i: { expiresAt: Date; revokedAt: Date | null; uses: number; maxUses: number }, now = new Date()): InviteState {
  if (i.revokedAt) return "revoked";
  if (i.uses >= i.maxUses) return "used";
  if (i.expiresAt <= now) return "expired";
  return "ok";
}

export async function createInvite(
  senderId: string,
  target: { kind: "list"; listId: string } | { kind: "team"; teamId: string },
  opts: { role: MemberRole; email?: string | null; maxUses?: number },
) {
  const t = newToken();
  const maxUses = Math.min(Math.max(opts.maxUses ?? 1, 1), 50);
  const invite = await withCollab(() =>
    db.shareInvite.create({
      data: {
        kind: target.kind,
        listId: target.kind === "list" ? target.listId : null,
        teamId: target.kind === "team" ? target.teamId : null,
        invitedById: senderId,
        email: opts.email?.trim().toLowerCase() || null,
        role: opts.role,
        tokenHash: t.tokenHash,
        tokenEnc: t.tokenEnc,
        maxUses,
        expiresAt: new Date(Date.now() + INVITE_DAYS * 864e5),
      },
    }),
  );
  return { invite, token: t.token };
}

/** What an invite token points at, for the accept page. */
export async function previewInvite(token: string) {
  if (!looksLikeToken(token)) return null;
  const inv = await withCollab(() =>
    db.shareInvite.findUnique({
      where: { tokenHash: hashToken(token) },
      include: {
        invitedBy: { select: { name: true } },
        team: { select: { id: true, name: true } },
        list: { select: { id: true, project: { select: { name: true, color: true } } } },
      },
    }),
  );
  if (!inv) return null;
  return {
    kind: inv.kind as "team" | "list",
    role: inv.role as MemberRole,
    from: inv.invitedBy.name,
    name: inv.kind === "team" ? (inv.team?.name ?? "Team") : (inv.list?.project.name ?? "List"),
    color: inv.list?.project.color ?? null,
    targetId: inv.kind === "team" ? inv.teamId : inv.listId,
    state: inviteState(inv),
  };
}

/** Joins the team / list the invite is for. Accepting again (already a member) is harmless and keeps the stronger role. */
export async function acceptInvite(userId: string, token: string) {
  if (!looksLikeToken(token)) throw new ApiError(404, "Invite not found");
  return withCollab(() =>
    db.$transaction(async (tx) => {
      const inv = await tx.shareInvite.findUnique({ where: { tokenHash: hashToken(token) }, include: { list: true, team: true } });
      if (!inv) throw new ApiError(404, "Invite not found");
      const state = inviteState(inv);
      const role = isMemberRole(inv.role) ? inv.role : "viewer";
      if (inv.kind === "list" && inv.list) {
        if (inv.list.ownerId === userId) return { kind: "list" as const, id: inv.list.id, already: true };
        const existing = await tx.sharedListMember.findUnique({ where: { listId_userId: { listId: inv.list.id, userId } } });
        if (existing) return { kind: "list" as const, id: inv.list.id, already: true };
        if (state !== "ok") throw new ApiError(410, INVITE_GONE[state]);
        await tx.sharedListMember.create({ data: { listId: inv.list.id, userId, role } });
        await tx.shareInvite.update({ where: { id: inv.id }, data: { uses: { increment: 1 } } });
        return { kind: "list" as const, id: inv.list.id, already: false };
      }
      if (inv.kind === "team" && inv.team) {
        if (inv.team.ownerId === userId) return { kind: "team" as const, id: inv.team.id, already: true };
        const existing = await tx.teamMember.findUnique({ where: { teamId_userId: { teamId: inv.team.id, userId } } });
        if (existing) return { kind: "team" as const, id: inv.team.id, already: true };
        if (state !== "ok") throw new ApiError(410, INVITE_GONE[state]);
        await tx.teamMember.create({ data: { teamId: inv.team.id, userId, role } });
        await tx.shareInvite.update({ where: { id: inv.id }, data: { uses: { increment: 1 } } });
        return { kind: "team" as const, id: inv.team.id, already: false };
      }
      throw new ApiError(404, "Invite not found");
    }),
  );
}

export const INVITE_GONE: Record<Exclude<InviteState, "ok">, string> = {
  expired: "This invite has expired. Ask for a new one.",
  revoked: "This invite was cancelled.",
  used: "This invite has already been used. Ask for a new one.",
};

// ------------------------------------------------------------------ tasks in a shared list

export const sharedTaskSelect = {
  id: true,
  title: true,
  description: true,
  dueDate: true,
  startTime: true,
  priority: true,
  status: true,
  completedAt: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
  subtasks: { select: { id: true, title: true, done: true }, orderBy: { sortOrder: "asc" } },
  assignment: { select: { assigneeId: true, createdById: true, completedById: true, assignee: { select: { id: true, name: true } } } },
} satisfies Prisma.TaskSelect;

export type SharedTaskInput = {
  title?: string;
  description?: string | null;
  dueDate?: Date | null;
  priority?: Priority;
  done?: boolean;
  assigneeId?: string | null;
};

/** People who can be assigned tasks in a list: owner, members and (when shared with a team) the team. */
export async function listPeople(list: { id: string; ownerId: string; teamId: string | null }) {
  const owner = await db.user.findUnique({ where: { id: list.ownerId }, select: { id: true, name: true, avatarUrl: true } });
  const members = await db.sharedListMember.findMany({ where: { listId: list.id }, include: { user: { select: { id: true, name: true, avatarUrl: true } } }, orderBy: { createdAt: "asc" } });
  const people = new Map<string, { id: string; name: string; avatarUrl: string | null; role: Role; via: "owner" | "member" | "team" }>();
  if (owner) people.set(owner.id, { ...owner, role: "owner", via: "owner" });
  for (const m of members) if (!people.has(m.userId)) people.set(m.userId, { ...m.user, role: isMemberRole(m.role) ? m.role : "viewer", via: "member" });
  if (list.teamId) {
    const team = await db.team.findUnique({ where: { id: list.teamId }, include: { owner: { select: { id: true, name: true, avatarUrl: true } }, members: { include: { user: { select: { id: true, name: true, avatarUrl: true } } } } } });
    if (team) {
      if (!people.has(team.ownerId)) people.set(team.ownerId, { ...team.owner, role: "editor", via: "team" });
      for (const m of team.members) if (!people.has(m.userId)) people.set(m.userId, { ...m.user, role: isMemberRole(m.role) ? m.role : "viewer", via: "team" });
    }
  }
  return [...people.values()];
}

async function assertAssignable(list: { id: string; ownerId: string; teamId: string | null }, assigneeId: string | null | undefined) {
  if (!assigneeId) return;
  const role = await listRole(assigneeId, list);
  if (!role) throw new ApiError(400, "That person isn't in this list");
}

export async function createSharedTask(userId: string, listId: string, input: SharedTaskInput & { title: string }) {
  const { list } = await requireList(userId, listId, "editor");
  await assertAssignable(list, input.assigneeId);
  const last = await db.task.findFirst({ where: { projectId: list.projectId, userId: list.ownerId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
  const task = await db.task.create({
    data: {
      userId: list.ownerId,
      projectId: list.projectId,
      title: input.title.trim(),
      description: input.description || null,
      dueDate: input.dueDate ?? null,
      priority: input.priority ?? "MEDIUM",
      sortOrder: (last?.sortOrder ?? 0) + 1,
      assignment: { create: { assigneeId: input.assigneeId ?? null, createdById: userId } },
    },
    select: sharedTaskSelect,
  });
  return { list, task };
}

export async function updateSharedTask(userId: string, listId: string, taskId: string, input: SharedTaskInput) {
  const { list } = await requireList(userId, listId, "editor");
  const existing = await db.task.findFirst({ where: { id: taskId, projectId: list.projectId, userId: list.ownerId, deletedAt: null } });
  if (!existing) throw new ApiError(404, "Task not found");
  if (input.assigneeId !== undefined) await assertAssignable(list, input.assigneeId);
  const status: TaskStatus | undefined = input.done === undefined ? undefined : input.done ? "COMPLETED" : existing.status === "COMPLETED" ? "NOT_STARTED" : existing.status;
  const task = await db.task.update({
    where: { id: taskId },
    data: {
      ...(input.title !== undefined ? { title: input.title.trim() } : {}),
      ...(input.description !== undefined ? { description: input.description || null } : {}),
      ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      ...(status !== undefined ? { status, completedAt: input.done ? (existing.completedAt ?? new Date()) : null } : {}),
      assignment: {
        upsert: {
          create: { assigneeId: input.assigneeId ?? null, completedById: input.done ? userId : null },
          update: {
            ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
            ...(input.done !== undefined ? { completedById: input.done ? userId : null } : {}),
          },
        },
      },
    },
    select: sharedTaskSelect,
  });
  return { list, task, assignedNow: input.assigneeId !== undefined && input.assigneeId !== null };
}

/** Moves a task to the owner's Recently Deleted (they can restore it). */
export async function deleteSharedTask(userId: string, listId: string, taskId: string) {
  const { list } = await requireList(userId, listId, "editor");
  const r = await db.task.updateMany({ where: { id: taskId, projectId: list.projectId, userId: list.ownerId, deletedAt: null }, data: { deletedAt: new Date() } });
  if (!r.count) throw new ApiError(404, "Task not found");
}

export async function sharedTasks(list: { projectId: string; ownerId: string }) {
  return db.task.findMany({
    where: { projectId: list.projectId, userId: list.ownerId, deletedAt: null, archivedAt: null },
    select: sharedTaskSelect,
    orderBy: [{ completedAt: { sort: "asc", nulls: "first" } }, { sortOrder: "asc" }, { createdAt: "asc" }],
    take: 500,
  });
}
