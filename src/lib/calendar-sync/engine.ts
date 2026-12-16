import "server-only";
import { Prisma, type CalendarConnection } from "@prisma/client";
import { db } from "../db";
import { decrypt, encrypt } from "../crypto";
import { userTz } from "../calendar-ics";
import { CalendarSyncError, PAST_DAYS, googleApi, graphApi, isProviderId, providerConfig, refreshCsToken, type CalendarApi, type LocalEvent, type RemoteEvent } from "./providers";

/**
 * The sync engine. One run per connection:
 *   1. pull  — remote changes since the last sync token are applied here (new, changed, deleted);
 *   2. push  — local events created/changed/deleted since they were last synced are sent there.
 * A CalendarEventLink remembers which remote event a local one maps to, the remote version (etag /
 * changeKey) we last saw or wrote, and the local updatedAt at that moment, so each side only sends
 * real changes and our own writes don't bounce back. When both sides changed the same event, the most
 * recent edit wins. Changes to single occurrences of a repeating event aren't synced (series only).
 */

export const CS_NEEDS_MIGRATION = "Two-way calendar sync needs a database update first (prisma/pending-migrations/20261216090000_teams_calendar_sync).";

export function isMissingSyncTable(err: unknown) {
  if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2021" || err.code === "P2022")) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /CalendarConnection|CalendarEventLink/.test(msg) && /does not exist|no such table/i.test(msg);
}

export type SyncStats = { pulledNew: number; pulledChanged: number; pulledDeleted: number; pushedNew: number; pushedChanged: number; pushedDeleted: number; conflicts: number };
const emptyStats = (): SyncStats => ({ pulledNew: 0, pulledChanged: 0, pulledDeleted: 0, pushedNew: 0, pushedChanged: 0, pushedDeleted: 0, conflicts: 0 });

const MAX_PUSH = 200;

const localShape = (e: LocalEvent) => ({ title: e.title, description: e.description, location: e.location, start: e.start, end: e.end, allDay: e.allDay, recurrence: e.recurrence });

/** Runs one sync for a connection with the given API. Exported for tests (pass a fake API). */
export async function runSync(conn: Pick<CalendarConnection, "id" | "userId" | "syncToken">, api: CalendarApi): Promise<{ stats: SyncStats; syncToken: string | null }> {
  const stats = emptyStats();

  // ---------------- pull
  let page;
  try {
    page = await api.listChanges(conn.syncToken);
  } catch (err) {
    if (err instanceof CalendarSyncError && err.status === 410) page = await api.listChanges(null); // token expired: full resync
    else throw err;
  }
  const links = await db.calendarEventLink.findMany({ where: { connectionId: conn.id } });
  const byExternal = new Map(links.map((l) => [l.externalId, l]));
  const linkedExternal = new Set(links.map((l) => l.externalId));

  for (const r of page.events) {
    const link = byExternal.get(r.id);
    if (r.cancelled) {
      if (link?.eventId) {
        await db.calendarEvent.updateMany({ where: { id: link.eventId, userId: conn.userId, deletedAt: null }, data: { deletedAt: new Date() } });
        stats.pulledDeleted++;
      }
      if (link) await db.calendarEventLink.delete({ where: { id: link.id } }).catch(() => {});
      continue;
    }
    // Google exceptions to a repeating event, and Outlook occurrences of a series we already mirror: skip
    // (the series itself is what we sync). Outlook occurrences of other series come in as single events.
    if (r.exceptionOnly || (r.seriesId && linkedExternal.has(r.seriesId))) continue;
    if (link && link.etag && r.etag && link.etag === r.etag) continue; // our own write coming back, or unchanged

    if (link?.eventId) {
      const local = await db.calendarEvent.findFirst({ where: { id: link.eventId, userId: conn.userId } });
      if (!local) continue;
      const localChanged = local.updatedAt.getTime() > link.localUpdatedAt.getTime();
      if (localChanged) {
        stats.conflicts++;
        // Newest edit wins; when the remote one is older we keep ours and the push step sends it.
        if (!r.updated || r.updated.getTime() <= local.updatedAt.getTime()) continue;
      }
      // Hourly / custom repeats can't be expressed there, so a plain remote edit keeps ours.
      const keepRecurrence = r.recurrence === "NONE" && (local.recurrence === "HOURLY" || local.recurrence === "CUSTOM");
      const updated = await db.calendarEvent.update({ where: { id: local.id }, data: { ...remoteFields(r), ...(keepRecurrence ? { recurrence: local.recurrence } : {}), deletedAt: null } });
      await db.calendarEventLink.update({ where: { id: link.id }, data: { etag: r.etag, localUpdatedAt: updated.updatedAt } });
      stats.pulledChanged++;
    } else {
      const created = await db.calendarEvent.create({ data: { userId: conn.userId, ...remoteFields(r) } });
      if (link) await db.calendarEventLink.update({ where: { id: link.id }, data: { eventId: created.id, etag: r.etag, localUpdatedAt: created.updatedAt } });
      else {
        const nl = await db.calendarEventLink.create({ data: { connectionId: conn.id, eventId: created.id, externalId: r.id, etag: r.etag, localUpdatedAt: created.updatedAt } });
        byExternal.set(r.id, nl);
      }
      stats.pulledNew++;
    }
  }

  // ---------------- push
  const fresh = await db.calendarEventLink.findMany({ where: { connectionId: conn.id }, include: { event: true } });
  // Local event hard-deleted (link kept with eventId null) or moved to Recently Deleted → delete remotely.
  for (const l of fresh) {
    if (l.event && !l.event.deletedAt) continue;
    await api.remove(l.externalId);
    await db.calendarEventLink.delete({ where: { id: l.id } });
    stats.pushedDeleted++;
  }
  // Changed locally since the last sync.
  for (const l of fresh) {
    const e = l.event;
    if (!e || e.deletedAt || e.updatedAt.getTime() <= l.localUpdatedAt.getTime()) continue;
    const res = await api.update(l.externalId, localShape(e));
    if (!res) {
      // Deleted on the other side while we changed it here: recreate it there.
      const c = await api.create(localShape(e));
      await db.calendarEventLink.update({ where: { id: l.id }, data: { externalId: c.id, etag: c.etag, localUpdatedAt: e.updatedAt } });
    } else await db.calendarEventLink.update({ where: { id: l.id }, data: { etag: res.etag, localUpdatedAt: e.updatedAt } });
    stats.pushedChanged++;
  }
  // New local events (recent and upcoming, plus repeating ones) that aren't linked yet.
  const since = new Date(Date.now() - PAST_DAYS * 864e5);
  const unlinked = await db.calendarEvent.findMany({
    where: { userId: conn.userId, deletedAt: null, isDemo: false, syncLinks: { none: { connectionId: conn.id } }, OR: [{ end: { gte: since } }, { recurrence: { not: "NONE" } }] },
    orderBy: { start: "asc" },
    take: MAX_PUSH,
  });
  for (const e of unlinked) {
    const c = await api.create(localShape(e));
    await db.calendarEventLink.create({ data: { connectionId: conn.id, eventId: e.id, externalId: c.id, etag: c.etag, localUpdatedAt: e.updatedAt } });
    stats.pushedNew++;
  }

  return { stats, syncToken: page.nextSyncToken ?? conn.syncToken };
}

function remoteFields(r: RemoteEvent) {
  return { title: r.title, description: r.description, location: r.location, start: r.start, end: r.end, allDay: r.allDay, recurrence: r.recurrence };
}

// ---------------------------------------------------------------- tokens & running

export async function accessTokenFor(conn: CalendarConnection) {
  if (conn.accessTokenEnc && conn.accessExpires && conn.accessExpires > new Date()) {
    try {
      return decrypt(conn.accessTokenEnc);
    } catch {
      /* fall through to refresh */
    }
  }
  if (!isProviderId(conn.provider)) throw new CalendarSyncError("Unknown calendar provider", true);
  const cfg = providerConfig(conn.provider);
  if (!cfg) throw new CalendarSyncError("This calendar provider isn't set up on the server any more.", false, 503);
  const t = await refreshCsToken(conn.provider, decrypt(conn.refreshTokenEnc), cfg);
  await db.calendarConnection.update({
    where: { id: conn.id },
    data: { accessTokenEnc: encrypt(t.accessToken), accessExpires: t.expiresAt, ...(t.refreshToken ? { refreshTokenEnc: encrypt(t.refreshToken) } : {}) },
  });
  return t.accessToken;
}

export function apiFor(conn: CalendarConnection, token: string, tz: string): CalendarApi {
  return conn.provider === "google" ? googleApi(token, tz, conn.calendarId) : graphApi(token, tz);
}

/** Syncs one connection end to end and records the outcome on it. */
export async function syncConnection(conn: CalendarConnection) {
  try {
    const tz = await userTz(conn.userId);
    const token = await accessTokenFor(conn);
    const { stats, syncToken } = await runSync(conn, apiFor(conn, token, tz));
    await db.calendarConnection.update({ where: { id: conn.id }, data: { syncToken, lastSyncedAt: new Date(), lastError: null } });
    return { ok: true as const, stats };
  } catch (err) {
    const message = err instanceof CalendarSyncError ? err.message : "Sync failed. It'll try again shortly.";
    if (!(err instanceof CalendarSyncError)) console.error("[calendar-sync]", err);
    await db.calendarConnection.update({ where: { id: conn.id }, data: { lastError: message.slice(0, 300), ...(err instanceof CalendarSyncError && err.reconnect ? { accessTokenEnc: null, accessExpires: null } : {}) } }).catch(() => {});
    return { ok: false as const, error: message, reconnect: err instanceof CalendarSyncError && err.reconnect };
  }
}

const AUTO_EVERY_MS = 10 * 60_000;

/** Called by the dispatcher: syncs a few connections that haven't synced for 10 minutes. Quiet when the tables aren't there yet. */
export async function syncDueConnections(limit = 5) {
  try {
    const due = await db.calendarConnection.findMany({
      where: { OR: [{ lastSyncedAt: null }, { lastSyncedAt: { lt: new Date(Date.now() - AUTO_EVERY_MS) } }], lastError: { not: { startsWith: "Calendar access was revoked" } } },
      orderBy: { lastSyncedAt: { sort: "asc", nulls: "first" } },
      take: limit,
    });
    let synced = 0;
    for (const c of due) if ((await syncConnection(c)).ok) synced++;
    return synced;
  } catch (err) {
    if (!isMissingSyncTable(err)) console.error("[calendar-sync] scheduled run failed", err);
    return 0;
  }
}
