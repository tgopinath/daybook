import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CalendarApi, LocalEvent, RemoteEvent } from "./providers";

process.env.VAULT_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");

vi.mock("@/lib/db", async () => {
  const { createTestDb } = await import("@/test/pending-db");
  return { db: createTestDb() };
});

type Mods = { db: typeof import("../db")["db"]; p: typeof import("./providers"); e: typeof import("./engine") };
let m: Mods;
let userId = "";

beforeAll(async () => {
  m = { db: (await import("../db")).db, p: await import("./providers"), e: await import("./engine") };
  userId = (await m.db.user.create({ data: { email: "sync@example.com", name: "Sync", passwordHash: "x", settings: { create: { timezone: "Asia/Kolkata" } } } })).id;
});

/** An in-memory remote calendar that behaves like Google/Graph for the engine. */
class FakeRemote implements CalendarApi {
  events = new Map<string, RemoteEvent>();
  pending: RemoteEvent[] = [];
  n = 0;
  v = 0;
  creates = 0;
  updates = 0;
  removes = 0;
  remoteEdit(id: string, change: Partial<RemoteEvent>) {
    const ev = { ...this.events.get(id)!, ...change, etag: `e${++this.v}`, updated: new Date(Date.now() + 1000) };
    this.events.set(id, ev);
    this.pending.push(ev);
  }
  remoteAdd(ev: Omit<RemoteEvent, "id" | "etag" | "updated" | "cancelled">) {
    const full: RemoteEvent = { ...ev, id: `r${++this.n}`, etag: `e${++this.v}`, updated: new Date(), cancelled: false };
    this.events.set(full.id, full);
    this.pending.push(full);
    return full.id;
  }
  remoteDelete(id: string) {
    this.events.delete(id);
    this.pending.push({ id, etag: null, cancelled: true, updated: new Date(), title: "", description: null, location: null, start: new Date(0), end: new Date(0), allDay: false, recurrence: "NONE" });
  }
  async listChanges() {
    const events = this.pending;
    this.pending = [];
    return { events, nextSyncToken: `t${this.v}` };
  }
  async create(e: LocalEvent) {
    this.creates++;
    const id = `r${++this.n}`;
    const ev: RemoteEvent = { ...e, id, etag: `e${++this.v}`, updated: new Date(), cancelled: false };
    this.events.set(id, ev);
    this.pending.push(ev); // our own write shows up in the next change feed, like the real APIs
    return { id, etag: ev.etag };
  }
  async update(id: string, e: LocalEvent) {
    if (!this.events.has(id)) return null;
    this.updates++;
    const ev: RemoteEvent = { ...this.events.get(id)!, ...e, etag: `e${++this.v}`, updated: new Date() };
    this.events.set(id, ev);
    this.pending.push(ev);
    return { etag: ev.etag };
  }
  async remove(id: string) {
    this.removes++;
    this.events.delete(id);
  }
}

describe("mapping", () => {
  it("reads simple RRULEs and refuses fancy ones", () => {
    expect(m.p.rruleToRecurrence(undefined)).toBe("NONE");
    expect(m.p.rruleToRecurrence(["RRULE:FREQ=WEEKLY"])).toBe("WEEKLY");
    expect(m.p.rruleToRecurrence(["RRULE:FREQ=WEEKLY;BYDAY=MO"])).toBe("WEEKLY");
    expect(m.p.rruleToRecurrence(["RRULE:FREQ=MONTHLY;INTERVAL=1"])).toBe("MONTHLY");
    expect(m.p.rruleToRecurrence(["RRULE:FREQ=WEEKLY;BYDAY=MO,WE"])).toBeNull();
    expect(m.p.rruleToRecurrence(["RRULE:FREQ=DAILY;COUNT=5"])).toBeNull();
    expect(m.p.rruleToRecurrence(["RRULE:FREQ=DAILY;INTERVAL=2"])).toBeNull();
  });

  it("maps Google events both ways, including all-day dates", () => {
    const tz = "Asia/Kolkata";
    const timed = m.p.fromGoogle({ id: "g1", etag: '"1"', summary: " Standup ", start: { dateTime: "2026-12-16T09:30:00+05:30" }, end: { dateTime: "2026-12-16T10:00:00+05:30" }, recurrence: ["RRULE:FREQ=DAILY"] }, tz)!;
    expect(timed).toMatchObject({ title: "Standup", allDay: false, recurrence: "DAILY" });
    expect(timed.start.toISOString()).toBe("2026-12-16T04:00:00.000Z");
    const allDay = m.p.fromGoogle({ id: "g2", summary: "Pongal", start: { date: "2027-01-14" }, end: { date: "2027-01-15" } }, tz)!;
    expect(allDay.allDay).toBe(true);
    const back = m.p.toGoogle({ ...allDay, description: null, location: null }, tz);
    expect(back.start).toEqual({ date: "2027-01-14" });
    expect(back.end).toEqual({ date: "2027-01-15" });
    expect(m.p.toGoogle({ ...timed }, tz).recurrence).toEqual(["RRULE:FREQ=DAILY"]);
    expect(m.p.fromGoogle({ id: "g3", status: "cancelled" }, tz)?.cancelled).toBe(true);
    expect(m.p.fromGoogle({ id: "g4_x", recurringEventId: "g4", summary: "moved", start: { dateTime: "2026-12-16T09:30:00Z" }, end: { dateTime: "2026-12-16T10:00:00Z" } }, tz)?.exceptionOnly).toBe(true);
  });

  it("maps Graph events both ways", () => {
    const tz = "Asia/Kolkata";
    const ev = m.p.fromGraph({ id: "m1", changeKey: "ck", subject: "Review", start: { dateTime: "2026-12-16T04:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-12-16T05:00:00.0000000", timeZone: "UTC" }, type: "singleInstance" }, tz)!;
    expect(ev.start.toISOString()).toBe("2026-12-16T04:00:00.000Z");
    expect(ev.etag).toBe("ck");
    expect(m.p.fromGraph({ id: "m2", "@removed": { reason: "deleted" } }, tz)?.cancelled).toBe(true);
    const occ = m.p.fromGraph({ id: "m3", type: "occurrence", seriesMasterId: "m9", subject: "x", start: { dateTime: "2026-12-16T04:00:00", timeZone: "UTC" }, end: { dateTime: "2026-12-16T05:00:00", timeZone: "UTC" } }, tz)!;
    expect(occ.seriesId).toBe("m9");
    const out = m.p.toGraph({ title: "Gym", description: null, location: null, start: new Date("2026-12-14T01:30:00Z"), end: new Date("2026-12-14T02:30:00Z"), allDay: false, recurrence: "WEEKLY" }, tz);
    expect(out.start).toEqual({ dateTime: "2026-12-14T01:30:00.000", timeZone: "UTC" });
    expect((out.recurrence as { pattern: { daysOfWeek: string[] } }).pattern.daysOfWeek).toEqual(["monday"]);
  });

  it("builds consent URLs with offline access and PKCE", () => {
    const a = m.p.newCsAttempt("u1", "google");
    const g = new URL(m.p.csAuthorizationUrl("google", a, { clientId: "c", clientSecret: "s" }, "https://x.test/cb"));
    expect(g.searchParams.get("access_type")).toBe("offline");
    expect(g.searchParams.get("scope")).toContain("calendar.events");
    expect(g.searchParams.get("code_challenge_method")).toBe("S256");
    const ms = new URL(m.p.csAuthorizationUrl("microsoft", a, { clientId: "c", clientSecret: "s", tenant: "common" }, "https://x.test/cb"));
    expect(ms.host).toBe("login.microsoftonline.com");
    expect(ms.searchParams.get("scope")).toContain("Calendars.ReadWrite");
    expect(ms.searchParams.get("scope")).toContain("offline_access");
  });

  it("refreshes tokens and flags revoked access", async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ access_token: "a", expires_in: 3600, scope: "openid https://www.googleapis.com/auth/calendar.events" })));
    const t = await m.p.refreshCsToken("google", "r", { clientId: "c", clientSecret: "s" }, ok as unknown as typeof fetch);
    expect(t.accessToken).toBe("a");
    const bad = vi.fn(async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }));
    await expect(m.p.refreshCsToken("microsoft", "r", { clientId: "c", clientSecret: "s" }, bad as unknown as typeof fetch)).rejects.toMatchObject({ reconnect: true });
  });

  it("follows Google pages and restarts on an expired sync token", async () => {
    const calls: string[] = [];
    const f = vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes("syncToken=old")) return new Response("{}", { status: 410 });
      if (!url.includes("pageToken")) return new Response(JSON.stringify({ items: [{ id: "a", summary: "A", start: { dateTime: "2026-12-16T09:00:00Z" }, end: { dateTime: "2026-12-16T10:00:00Z" } }], nextPageToken: "p2" }));
      return new Response(JSON.stringify({ items: [{ id: "b", status: "cancelled" }], nextSyncToken: "new" }));
    });
    const api = m.p.googleApi("tok", "UTC", "primary", f as unknown as typeof fetch);
    await expect(api.listChanges("old")).rejects.toMatchObject({ status: 410 });
    const page = await api.listChanges(null);
    expect(page.events.map((e) => e.id)).toEqual(["a", "b"]);
    expect(page.nextSyncToken).toBe("new");
    expect(calls.at(-1)).toContain("pageToken=p2");
  });
});

describe("two-way sync engine", () => {
  let connId = "";
  let remote: FakeRemote;
  const conn = () => m.db.calendarConnection.findUniqueOrThrow({ where: { id: connId } });
  async function sync() {
    const c = await conn();
    const r = await m.e.runSync(c, remote);
    await m.db.calendarConnection.update({ where: { id: c.id }, data: { syncToken: r.syncToken } });
    return r.stats;
  }

  beforeEach(async () => {
    await m.db.calendarEvent.deleteMany({ where: { userId } });
    await m.db.calendarConnection.deleteMany({ where: { userId } });
    connId = (await m.db.calendarConnection.create({ data: { userId, provider: "google", refreshTokenEnc: "x" } })).id;
    remote = new FakeRemote();
  });

  const soon = (h: number) => new Date(Date.now() + h * 3600_000);

  it("pushes local events and pulls remote ones, without echoing its own writes", async () => {
    await m.db.calendarEvent.create({ data: { userId, title: "Dentist", start: soon(24), end: soon(25) } });
    remote.remoteAdd({ title: "Flight", description: null, location: "MAA", start: soon(48), end: soon(50), allDay: false, recurrence: "NONE" });
    const s1 = await sync();
    expect(s1).toMatchObject({ pulledNew: 1, pushedNew: 1 });
    expect(remote.events.size).toBe(2);
    const titles = (await m.db.calendarEvent.findMany({ where: { userId }, orderBy: { start: "asc" } })).map((e) => e.title);
    expect(titles).toEqual(["Dentist", "Flight"]);
    // The next run sees only our own write coming back: nothing changes.
    const s2 = await sync();
    expect(s2).toMatchObject({ pulledNew: 0, pulledChanged: 0, pushedNew: 0, pushedChanged: 0 });
  });

  it("sends local edits and deletes there, and applies remote edits and deletes here", async () => {
    const local = await m.db.calendarEvent.create({ data: { userId, title: "Call", start: soon(5), end: soon(6) } });
    await sync();
    const link = await m.db.calendarEventLink.findFirstOrThrow({ where: { eventId: local.id } });

    await new Promise((r) => setTimeout(r, 5));
    await m.db.calendarEvent.update({ where: { id: local.id }, data: { title: "Call mum" } });
    expect(await sync()).toMatchObject({ pushedChanged: 1 });
    expect(remote.events.get(link.externalId)?.title).toBe("Call mum");

    remote.remoteEdit(link.externalId, { title: "Call mum (moved)", start: soon(7), end: soon(8) });
    expect(await sync()).toMatchObject({ pulledChanged: 1, pushedChanged: 0 });
    expect((await m.db.calendarEvent.findUniqueOrThrow({ where: { id: local.id } })).title).toBe("Call mum (moved)");

    remote.remoteDelete(link.externalId);
    expect(await sync()).toMatchObject({ pulledDeleted: 1 });
    expect((await m.db.calendarEvent.findUniqueOrThrow({ where: { id: local.id } })).deletedAt).not.toBeNull();

    const other = await m.db.calendarEvent.create({ data: { userId, title: "Gym", start: soon(9), end: soon(10) } });
    await sync();
    const otherLink = await m.db.calendarEventLink.findFirstOrThrow({ where: { eventId: other.id } });
    await m.db.calendarEvent.update({ where: { id: other.id }, data: { deletedAt: new Date() } });
    expect(await sync()).toMatchObject({ pushedDeleted: 1 });
    expect(remote.events.has(otherLink.externalId)).toBe(false);
  });

  it("deletes the remote copy when a local event is purged for good", async () => {
    const e = await m.db.calendarEvent.create({ data: { userId, title: "Temp", start: soon(3), end: soon(4) } });
    await sync();
    const link = await m.db.calendarEventLink.findFirstOrThrow({ where: { eventId: e.id } });
    await m.db.calendarEvent.delete({ where: { id: e.id } });
    expect(await sync()).toMatchObject({ pushedDeleted: 1 });
    expect(remote.events.has(link.externalId)).toBe(false);
  });

  it("resolves a conflict in favour of the newest edit", async () => {
    const e = await m.db.calendarEvent.create({ data: { userId, title: "Plan", start: soon(3), end: soon(4) } });
    await sync();
    const link = await m.db.calendarEventLink.findFirstOrThrow({ where: { eventId: e.id } });
    await new Promise((r) => setTimeout(r, 5));
    await m.db.calendarEvent.update({ where: { id: e.id }, data: { title: "Plan (here)" } });
    remote.remoteEdit(link.externalId, { title: "Plan (there)" }); // stamped 1 s in the future = newer
    const s = await sync();
    expect(s.conflicts).toBe(1);
    expect((await m.db.calendarEvent.findUniqueOrThrow({ where: { id: e.id } })).title).toBe("Plan (there)");
    expect(remote.events.get(link.externalId)?.title).toBe("Plan (there)");
  });

  it("recreates an event there when it was deleted there but changed here", async () => {
    const e = await m.db.calendarEvent.create({ data: { userId, title: "Keep", start: soon(3), end: soon(4) } });
    await sync();
    const link = await m.db.calendarEventLink.findFirstOrThrow({ where: { eventId: e.id } });
    remote.events.delete(link.externalId); // gone there, change feed not yet seen
    await new Promise((r) => setTimeout(r, 5));
    await m.db.calendarEvent.update({ where: { id: e.id }, data: { title: "Keep it" } });
    await sync();
    const relinked = await m.db.calendarEventLink.findFirstOrThrow({ where: { eventId: e.id } });
    expect(relinked.externalId).not.toBe(link.externalId);
    expect(remote.events.get(relinked.externalId)?.title).toBe("Keep it");
  });

  it("skips occurrences of a series it already mirrors and Google exceptions", async () => {
    const e = await m.db.calendarEvent.create({ data: { userId, title: "Weekly", start: soon(3), end: soon(4), recurrence: "WEEKLY" } });
    await sync();
    const link = await m.db.calendarEventLink.findFirstOrThrow({ where: { eventId: e.id } });
    remote.pending.push({ id: "occ1", etag: "x", cancelled: false, updated: new Date(), title: "Weekly", description: null, location: null, start: soon(171), end: soon(172), allDay: false, recurrence: "NONE", seriesId: link.externalId });
    remote.pending.push({ id: "exc1", etag: "y", cancelled: false, updated: new Date(), title: "Moved once", description: null, location: null, start: soon(5), end: soon(6), allDay: false, recurrence: "NONE", seriesId: "zzz", exceptionOnly: true });
    expect(await sync()).toMatchObject({ pulledNew: 0 });
  });

  it("does nothing scheduled when the tables are missing", async () => {
    expect(m.e.isMissingSyncTable(new Error('relation "CalendarConnection" does not exist'))).toBe(true);
    expect(m.e.isMissingSyncTable(new Error("other"))).toBe(false);
  });
});
