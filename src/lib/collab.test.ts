import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.VAULT_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

vi.mock("@/lib/db", async () => {
  const { createTestDb } = await import("@/test/pending-db");
  return { db: createTestDb() };
});

type Mods = { db: typeof import("./db")["db"]; c: typeof import("./collab") };
let m: Mods;
const ids = { owner: "", ana: "", ben: "", cara: "", project: "" };

beforeAll(async () => {
  m = { db: (await import("./db")).db, c: await import("./collab") };
  const mk = (email: string, name: string) => m.db.user.create({ data: { email, name, passwordHash: "x" } });
  ids.owner = (await mk("owner@example.com", "Owner")).id;
  ids.ana = (await mk("ana@example.com", "Ana")).id;
  ids.ben = (await mk("ben@example.com", "Ben")).id;
  ids.cara = (await mk("cara@example.com", "Cara")).id;
  ids.project = (await m.db.project.create({ data: { userId: ids.owner, name: "Groceries" } })).id;
});

describe("roles", () => {
  it("ranks roles", () => {
    expect(m.c.bestRole(["viewer", null, "editor"])).toBe("editor");
    expect(m.c.bestRole([null, undefined])).toBeNull();
    expect(m.c.roleAtLeast("editor", "viewer")).toBe(true);
    expect(m.c.roleAtLeast("viewer", "editor")).toBe(false);
    expect(m.c.roleAtLeast(null, "viewer")).toBe(false);
  });
  it("reads invite state", () => {
    const base = { expiresAt: new Date(Date.now() + 1000), revokedAt: null, uses: 0, maxUses: 1 };
    expect(m.c.inviteState(base)).toBe("ok");
    expect(m.c.inviteState({ ...base, uses: 1 })).toBe("used");
    expect(m.c.inviteState({ ...base, expiresAt: new Date(Date.now() - 1) })).toBe("expired");
    expect(m.c.inviteState({ ...base, revokedAt: new Date() })).toBe("revoked");
  });
});

describe("shared list flow", () => {
  let listId = "";
  it("only the owner can share their project", async () => {
    await expect(m.c.shareProject(ids.ana, ids.project)).rejects.toThrow(/not found/i);
    const list = await m.c.shareProject(ids.owner, ids.project);
    listId = list.id;
    const again = await m.c.shareProject(ids.owner, ids.project);
    expect(again.id).toBe(listId);
  });

  it("strangers can't open the list", async () => {
    await expect(m.c.requireList(ids.ana, listId)).rejects.toMatchObject({ status: 404 });
  });

  it("an invite adds an editor once, then is used up", async () => {
    const { token } = await m.c.createInvite(ids.owner, { kind: "list", listId }, { role: "editor" });
    const preview = await m.c.previewInvite(token);
    expect(preview).toMatchObject({ kind: "list", name: "Groceries", from: "Owner", state: "ok" });
    const r = await m.c.acceptInvite(ids.ana, token);
    expect(r).toMatchObject({ kind: "list", id: listId, already: false });
    // Accepting again as a member is harmless; a second person can't reuse it.
    expect(await m.c.acceptInvite(ids.ana, token)).toMatchObject({ already: true });
    await expect(m.c.acceptInvite(ids.ben, token)).rejects.toMatchObject({ status: 410 });
    expect((await m.c.requireList(ids.ana, listId)).role).toBe("editor");
  });

  it("members add, assign and complete tasks that belong to the owner's project", async () => {
    const { task } = await m.c.createSharedTask(ids.ana, listId, { title: " Milk ", assigneeId: ids.owner });
    expect(task.title).toBe("Milk");
    expect(task.assignment?.assignee?.name).toBe("Owner");
    const row = await m.db.task.findUnique({ where: { id: task.id } });
    expect(row).toMatchObject({ userId: ids.owner, projectId: ids.project });

    const done = await m.c.updateSharedTask(ids.ana, listId, task.id, { done: true });
    expect(done.task.status).toBe("COMPLETED");
    expect(done.task.completedAt).not.toBeNull();
    expect(done.task.assignment?.completedById).toBe(ids.ana);

    await expect(m.c.updateSharedTask(ids.ana, listId, task.id, { assigneeId: ids.cara })).rejects.toThrow(/isn't in this list/);
    const tasks = await m.c.sharedTasks({ projectId: ids.project, ownerId: ids.owner });
    expect(tasks.map((t) => t.title)).toEqual(["Milk"]);
  });

  it("viewers can read but not change", async () => {
    const { token } = await m.c.createInvite(ids.owner, { kind: "list", listId }, { role: "viewer" });
    await m.c.acceptInvite(ids.ben, token);
    expect((await m.c.requireList(ids.ben, listId)).role).toBe("viewer");
    await expect(m.c.createSharedTask(ids.ben, listId, { title: "Eggs" })).rejects.toMatchObject({ status: 403 });
  });

  it("sharing with a team lets its members in", async () => {
    const team = await m.db.team.create({ data: { ownerId: ids.owner, name: "Home" } });
    const { token } = await m.c.createInvite(ids.owner, { kind: "team", teamId: team.id }, { role: "editor" });
    expect(await m.c.acceptInvite(ids.cara, token)).toMatchObject({ kind: "team", already: false });
    await expect(m.c.requireList(ids.cara, listId)).rejects.toMatchObject({ status: 404 });
    await m.c.shareProject(ids.owner, ids.project, team.id);
    expect((await m.c.requireList(ids.cara, listId)).role).toBe("editor");
    const people = await m.c.listPeople({ id: listId, ownerId: ids.owner, teamId: team.id });
    expect(people.map((p) => p.name).sort()).toEqual(["Ana", "Ben", "Cara", "Owner"]);
    const mine = await m.c.accessibleLists(ids.cara);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ name: "Groceries", role: "editor", team: { name: "Home" } });
  });

  it("deleting moves the task to the owner's Recently Deleted", async () => {
    const { task } = await m.c.createSharedTask(ids.cara, listId, { title: "Bread" });
    await m.c.deleteSharedTask(ids.cara, listId, task.id);
    expect((await m.db.task.findUnique({ where: { id: task.id } }))?.deletedAt).not.toBeNull();
  });
});
