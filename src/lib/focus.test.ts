import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Runs against the in-memory demo database (PGlite + every migration), like demo-mode.test.ts.
const saved = { ...process.env };
process.env.DATABASE_URL = "";
delete process.env.VAPID_PRIVATE_KEY;
delete process.env.WHATSAPP_TOKEN;

type Mods = { db: typeof import("./db")["db"]; focus: typeof import("./focus"); tasks: typeof import("./tasks") };
let m: Mods;
let userId: string;

beforeAll(async () => {
  m = { db: (await import("./db")).db, focus: await import("./focus"), tasks: await import("./tasks") };
  const u = await m.db.user.create({ data: { email: `focus-test-${Date.now()}@example.invalid`, name: "Test", passwordHash: "x" } });
  userId = u.id;
});
afterAll(async () => {
  await m.db.user.delete({ where: { id: userId } }).catch(() => undefined);
  process.env = saved;
});

async function session(taskId: string | null, startedAt: Date, minutes: number, kind = "focus") {
  return m.db.focusSession.create({
    data: { userId, taskId, kind, plannedMinutes: minutes, breakMinutes: 5, startedAt, endsAt: new Date(startedAt.getTime() + minutes * 60_000) },
  });
}

describe("focus sessions (database)", () => {
  it("the migration adds the new columns and table", async () => {
    const t = await m.db.task.create({ data: { userId, title: "Bill", amount: 120000, templateKey: "eb-bill" } });
    expect(t.focusMinutes).toBe(0);
    expect(t.amount).toBe(120000);
    expect(await m.db.focusSession.count({ where: { userId } })).toBe(0);
  });

  it("finishing logs the planned minutes on the task exactly once", async () => {
    const task = await m.db.task.create({ data: { userId, title: "Write report" } });
    const s = await session(task.id, new Date(Date.now() - 26 * 60_000), 25);
    const [a, b] = await Promise.all([m.focus.endSession(s, "finish"), m.focus.endSession(s, "finish")]);
    expect([a, b].filter(Boolean)).toHaveLength(1); // the race has one winner
    const t = await m.db.task.findUniqueOrThrow({ where: { id: task.id } });
    expect(t.focusMinutes).toBe(25);
    const row = await m.db.focusSession.findUniqueOrThrow({ where: { id: s.id } });
    expect(row.status).toBe("COMPLETED");
    expect(row.minutes).toBe(25);
  });

  it("stopping early logs whole minutes worked; cancelling logs nothing", async () => {
    const task = await m.db.task.create({ data: { userId, title: "Study" } });
    const s1 = await session(task.id, new Date(Date.now() - 12.5 * 60_000), 25);
    await m.focus.endSession(s1, "stop");
    const s2 = await session(task.id, new Date(Date.now() - 5 * 60_000), 25);
    await m.focus.endSession(s2, "cancel");
    const t = await m.db.task.findUniqueOrThrow({ where: { id: task.id } });
    expect(t.focusMinutes).toBe(12);
    expect((await m.db.focusSession.findUniqueOrThrow({ where: { id: s2.id } })).status).toBe("CANCELLED");
  });

  it("breaks never add focus minutes", async () => {
    const task = await m.db.task.create({ data: { userId, title: "Break test" } });
    const s = await session(task.id, new Date(Date.now() - 6 * 60_000), 5, "break");
    await m.focus.endSession(s, "finish");
    expect((await m.db.task.findUniqueOrThrow({ where: { id: task.id } })).focusMinutes).toBe(0);
  });

  it("settleExpired finishes sessions that ran out while no timer was open", async () => {
    const task = await m.db.task.create({ data: { userId, title: "Closed tab" } });
    await session(task.id, new Date(Date.now() - 60 * 60_000), 25);
    const running = await session(task.id, new Date(), 25);
    expect(await m.focus.settleExpired(userId)).toBe(1);
    expect((await m.db.task.findUniqueOrThrow({ where: { id: task.id } })).focusMinutes).toBe(25);
    expect((await m.db.focusSession.findUniqueOrThrow({ where: { id: running.id } })).status).toBe("RUNNING");
    await m.focus.endSession(running, "cancel");
  });

  it("the dispatcher completes and notifies once (in-app; no WhatsApp)", async () => {
    const task = await m.db.task.create({ data: { userId, title: "Dispatch me" } });
    const s = await session(task.id, new Date(Date.now() - 30 * 60_000), 25);
    const n1 = await m.focus.dispatchFocus(new Date());
    const n2 = await m.focus.dispatchFocus(new Date());
    expect(n1).toBeGreaterThanOrEqual(1);
    expect(n2).toBe(0);
    const notes = await m.db.notification.findMany({ where: { userId, sourceId: s.id } });
    expect(notes).toHaveLength(1);
    expect(notes[0]!.title).toBe("Focus session done");
    expect(notes[0]!.body).toContain("Dispatch me");
    expect(notes[0]!.whatsappSent).toBe(false);
  });
});

describe("recurring template tasks", () => {
  it("completing an every-2-months task schedules the next one two months on, with amount and vault link", async () => {
    const v = await m.db.vaultItem.create({ data: { userId, category: "Custom", title: "EB connection", fieldsEnc: "x" } });
    const due = new Date("2026-12-15T18:29:00Z");
    const t = await m.db.task.create({
      data: { userId, title: "Pay EB bill", dueDate: due, recurrence: "MONTHLY", recurrenceRule: "every 2 months", amount: 120000, templateKey: "eb-bill", vaultItemId: v.id, reminderAt: new Date("2026-12-12T03:30:00Z") },
    });
    const { next } = await m.tasks.setTaskStatus(userId, t.id, "COMPLETED");
    expect(next).not.toBeNull();
    expect(next!.dueDate!.toISOString()).toBe("2027-02-15T18:29:00.000Z");
    expect(next!.reminderAt!.toISOString()).toBe("2027-02-12T03:30:00.000Z");
    expect(next!.recurrenceRule).toBe("every 2 months");
    expect(next!.amount).toBe(120000);
    expect(next!.vaultItemId).toBe(v.id);
    expect(next!.templateKey).toBe("eb-bill");
  });

  it("deleting a vault entry keeps the task and clears the link", async () => {
    const v = await m.db.vaultItem.create({ data: { userId, category: "Insurance", title: "LIC policy", fieldsEnc: "x" } });
    const t = await m.db.task.create({ data: { userId, title: "Pay LIC premium", vaultItemId: v.id } });
    await m.db.vaultItem.delete({ where: { id: v.id } });
    expect((await m.db.task.findUniqueOrThrow({ where: { id: t.id } })).vaultItemId).toBeNull();
  });
});
