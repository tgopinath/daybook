import "server-only";
import { createHash, randomBytes } from "crypto";
import type { Recurrence } from "@prisma/client";
import { addDaysKey, dayKey, zonedToUtc } from "../time";

/**
 * Two-way calendar sync: Google Calendar API and Microsoft Graph (Outlook / Microsoft 365).
 * Everything in this file is pure apart from `fetch`, which is injectable so it can be tested.
 *
 * Server configuration (all optional; without them the provider shows as "not set up"):
 *   Google:    GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET (the same OAuth client as Google sign-in), with the
 *              Google Calendar API enabled and the scope .../auth/calendar.events on the consent screen.
 *   Microsoft: MICROSOFT_CLIENT_ID / MICROSOFT_CLIENT_SECRET (Entra ID app registration, "Web" platform,
 *              delegated Graph permissions Calendars.ReadWrite, User.Read, offline_access);
 *              MICROSOFT_TENANT defaults to "common" (work, school and personal accounts).
 *   Redirect URI for both: <APP_URL>/api/calendar/connections/callback
 */

export type ProviderId = "google" | "microsoft";
export const PROVIDERS: ProviderId[] = ["google", "microsoft"];
export const PROVIDER_LABEL: Record<ProviderId, string> = { google: "Google Calendar", microsoft: "Outlook" };
export const isProviderId = (v: unknown): v is ProviderId => v === "google" || v === "microsoft";

export const CS_CALLBACK_PATH = "/api/calendar/connections/callback";
export const CS_COOKIE = "pad_cs_oauth";
export const CS_COOKIE_PATH = "/api/calendar/connections";

type Fetch = typeof fetch;
export type OAuthCfg = { clientId: string; clientSecret: string; tenant?: string };

export function providerConfig(p: ProviderId): OAuthCfg | null {
  const env = process.env;
  const id = (p === "google" ? env.GOOGLE_CLIENT_ID : env.MICROSOFT_CLIENT_ID)?.trim();
  const secret = (p === "google" ? env.GOOGLE_CLIENT_SECRET : env.MICROSOFT_CLIENT_SECRET)?.trim();
  if (!id || !secret) return null;
  return { clientId: id, clientSecret: secret, tenant: p === "microsoft" ? env.MICROSOFT_TENANT?.trim() || "common" : undefined };
}

export const ENV_NEEDED: Record<ProviderId, string> = {
  google: "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, with the Google Calendar API enabled",
  microsoft: "MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET (Microsoft Entra app registration)",
};

const GOOGLE_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/calendar.events"];
const MS_SCOPES = ["openid", "email", "offline_access", "User.Read", "Calendars.ReadWrite"];

function msBase(cfg: OAuthCfg) {
  return `https://login.microsoftonline.com/${encodeURIComponent(cfg.tenant || "common")}/oauth2/v2.0`;
}

export function newCsAttempt(userId: string, provider: ProviderId) {
  const verifier = randomBytes(32).toString("base64url");
  return { state: randomBytes(16).toString("base64url"), verifier, challenge: createHash("sha256").update(verifier).digest("base64url"), userId, provider };
}
export type CsAttempt = ReturnType<typeof newCsAttempt>;

export function csAuthorizationUrl(p: ProviderId, a: Pick<CsAttempt, "state" | "challenge">, cfg: OAuthCfg, redirect: string, email?: string) {
  const params: Record<string, string> = {
    client_id: cfg.clientId,
    redirect_uri: redirect,
    response_type: "code",
    state: a.state,
    code_challenge: a.challenge,
    code_challenge_method: "S256",
  };
  if (p === "google") {
    Object.assign(params, { scope: GOOGLE_SCOPES.join(" "), access_type: "offline", prompt: "consent", include_granted_scopes: "true" });
    if (email) params.login_hint = email;
    return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams(params)}`;
  }
  Object.assign(params, { scope: MS_SCOPES.join(" "), response_mode: "query", prompt: "select_account" });
  return `${msBase(cfg)}/authorize?${new URLSearchParams(params)}`;
}

export class CalendarSyncError extends Error {
  constructor(
    message: string,
    public reconnect = false,
    public status = 502,
  ) {
    super(message);
  }
}

export type Tokens = { accessToken: string; refreshToken: string | null; expiresAt: Date; email: string | null };

function emailFromIdToken(idToken: unknown): string | null {
  if (typeof idToken !== "string") return null;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")) as { email?: string; preferred_username?: string };
    const e = payload.email ?? payload.preferred_username;
    return typeof e === "string" && e.includes("@") ? e.toLowerCase() : null;
  } catch {
    return null;
  }
}

async function tokenRequest(p: ProviderId, cfg: OAuthCfg, form: Record<string, string>, f: Fetch): Promise<Tokens> {
  const url = p === "google" ? "https://oauth2.googleapis.com/token" : `${msBase(cfg)}/token`;
  const body = new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, ...form });
  if (p === "microsoft" && form.grant_type === "refresh_token") body.set("scope", MS_SCOPES.join(" "));
  const res = await f(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body, cache: "no-store" });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; id_token?: string; error?: string; error_description?: string; scope?: string };
  if (!res.ok || !json.access_token) {
    const revoked = json.error === "invalid_grant" || json.error === "interaction_required" || json.error === "unauthorized_client";
    throw new CalendarSyncError(revoked ? "Calendar access was revoked or expired. Connect again." : `Couldn't get calendar access (${json.error ?? res.status})`, revoked);
  }
  if (p === "google" && json.scope && !json.scope.includes("calendar.events")) throw new CalendarSyncError("Calendar access wasn't granted. Connect again and allow it.", true, 403);
  const expiresIn = Math.max(120, Number(json.expires_in) || 3600);
  return { accessToken: json.access_token, refreshToken: json.refresh_token ?? null, expiresAt: new Date(Date.now() + (expiresIn - 60) * 1000), email: emailFromIdToken(json.id_token) };
}

export function exchangeCsCode(p: ProviderId, code: string, verifier: string, redirect: string, cfg: OAuthCfg, f: Fetch = fetch) {
  return tokenRequest(p, cfg, { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect }, f);
}

export function refreshCsToken(p: ProviderId, refreshToken: string, cfg: OAuthCfg, f: Fetch = fetch) {
  return tokenRequest(p, cfg, { grant_type: "refresh_token", refresh_token: refreshToken }, f);
}

// ------------------------------------------------------------------ events

/** A remote event in the shape the sync engine understands. */
export type RemoteEvent = {
  id: string;
  etag: string | null;
  cancelled: boolean;
  updated: Date | null;
  title: string;
  description: string | null;
  location: string | null;
  start: Date;
  end: Date;
  allDay: boolean;
  recurrence: Recurrence;
  /** Graph occurrence of a series, or a Google exception to a repeating event. */
  seriesId?: string | null;
  /** A Google change to one occurrence of a repeating event (not synced on its own). */
  exceptionOnly?: boolean;
};

export type LocalEvent = { title: string; description: string | null; location: string | null; start: Date; end: Date; allDay: boolean; recurrence: Recurrence };

export type ChangePage = { events: RemoteEvent[]; nextSyncToken: string | null };

export interface CalendarApi {
  listChanges(syncToken: string | null): Promise<ChangePage>;
  create(e: LocalEvent): Promise<{ id: string; etag: string | null }>;
  update(id: string, e: LocalEvent): Promise<{ etag: string | null } | null>; // null = gone remotely
  remove(id: string): Promise<void>;
}

/** The past window pulled on the first sync (and pushed): older events stay where they are. */
export const PAST_DAYS = 30;
export const FUTURE_DAYS = 400;
const MAX_PAGES = 40;

const SIMPLE_FREQ: Record<string, Recurrence> = { DAILY: "DAILY", WEEKLY: "WEEKLY", MONTHLY: "MONTHLY", YEARLY: "YEARLY" };

/** RRULE lines → our Recurrence when it's a plain "every day/week/month/year"; anything fancier → null. */
export function rruleToRecurrence(lines: string[] | undefined | null): Recurrence | null {
  if (!lines?.length) return "NONE";
  const rrules = lines.filter((l) => l.startsWith("RRULE:"));
  if (rrules.length !== 1 || lines.length !== 1) return null;
  const parts = Object.fromEntries(rrules[0]!.slice(6).split(";").map((kv) => kv.split("=") as [string, string]));
  const keys = Object.keys(parts).filter((k) => !(k === "INTERVAL" && parts[k] === "1") && k !== "WKST");
  const freq = SIMPLE_FREQ[parts.FREQ ?? ""];
  if (!freq) return null;
  // BYDAY with a single day equal to the start day is what Google writes for "weekly"; we accept it.
  const extra = keys.filter((k) => k !== "FREQ" && !(k === "BYDAY" && freq === "WEEKLY" && /^[A-Z]{2}$/.test(parts.BYDAY ?? "")));
  return extra.length ? null : freq;
}

const PUSHABLE_FREQ: Recurrence[] = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"];

// ---- Google

type GEventTime = { date?: string; dateTime?: string; timeZone?: string };
type GEvent = {
  id: string;
  etag?: string;
  status?: string;
  updated?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: GEventTime;
  end?: GEventTime;
  recurrence?: string[];
  recurringEventId?: string;
};

export function fromGoogle(g: GEvent, tz: string): RemoteEvent | null {
  if (g.status === "cancelled") return { id: g.id, etag: g.etag ?? null, cancelled: true, updated: g.updated ? new Date(g.updated) : null, title: "", description: null, location: null, start: new Date(0), end: new Date(0), allDay: false, recurrence: "NONE", seriesId: g.recurringEventId ?? null };
  if (!g.start || !g.end) return null;
  const allDay = !!g.start.date;
  const start = allDay ? zonedToUtc(g.start.date!, "00:00", tz) : new Date(g.start.dateTime!);
  let end = allDay ? zonedToUtc(g.end.date ?? addDaysKey(g.start.date!, 1), "00:00", tz) : new Date(g.end.dateTime ?? g.start.dateTime!);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  if (end < start) end = start;
  return {
    id: g.id,
    etag: g.etag ?? null,
    cancelled: false,
    updated: g.updated ? new Date(g.updated) : null,
    title: (g.summary ?? "").trim().slice(0, 200) || "(No title)",
    description: g.description?.slice(0, 5000) || null,
    location: g.location?.slice(0, 300) || null,
    start,
    end,
    allDay,
    recurrence: rruleToRecurrence(g.recurrence) ?? "NONE",
    seriesId: g.recurringEventId ?? null,
    exceptionOnly: !!g.recurringEventId,
  };
}

export function toGoogle(e: LocalEvent, tz: string) {
  const body: Record<string, unknown> = { summary: e.title, description: e.description ?? "", location: e.location ?? "" };
  if (e.allDay) {
    const s = dayKey(e.start, tz);
    let en = dayKey(e.end, tz);
    if (en <= s) en = addDaysKey(s, 1);
    body.start = { date: s };
    body.end = { date: en };
  } else {
    body.start = { dateTime: e.start.toISOString(), timeZone: tz };
    body.end = { dateTime: (e.end > e.start ? e.end : e.start).toISOString(), timeZone: tz };
  }
  body.recurrence = PUSHABLE_FREQ.includes(e.recurrence) ? [`RRULE:FREQ=${e.recurrence}`] : [];
  return body;
}

export function googleApi(token: string, tz: string, calendarId = "primary", f: Fetch = fetch): CalendarApi {
  const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
  const call = async (url: string, init: RequestInit = {}) => {
    const res = await f(url, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers ?? {}) }, cache: "no-store" });
    if (res.status === 401) throw new CalendarSyncError("Google Calendar access expired. Connect again.", true, 401);
    return res;
  };
  return {
    async listChanges(syncToken) {
      const events: RemoteEvent[] = [];
      let pageToken: string | undefined;
      for (let i = 0; i < MAX_PAGES; i++) {
        const u = new URL(base);
        u.searchParams.set("maxResults", "250");
        if (syncToken) u.searchParams.set("syncToken", syncToken);
        else {
          u.searchParams.set("timeMin", new Date(Date.now() - PAST_DAYS * 864e5).toISOString());
          u.searchParams.set("showDeleted", "false");
        }
        if (pageToken) u.searchParams.set("pageToken", pageToken);
        const res = await call(u.toString());
        if (res.status === 410) throw new CalendarSyncError("SYNC_TOKEN_EXPIRED", false, 410);
        const json = (await res.json().catch(() => ({}))) as { items?: GEvent[]; nextPageToken?: string; nextSyncToken?: string; error?: { message?: string } };
        if (!res.ok) throw new CalendarSyncError(`Google Calendar: ${json.error?.message ?? res.status}`, false, res.status >= 500 ? 502 : res.status);
        for (const g of json.items ?? []) {
          const ev = fromGoogle(g, tz);
          if (ev) events.push(ev);
        }
        if (json.nextPageToken) pageToken = json.nextPageToken;
        else return { events, nextSyncToken: json.nextSyncToken ?? null };
      }
      return { events, nextSyncToken: null };
    },
    async create(e) {
      const res = await call(base, { method: "POST", body: JSON.stringify(toGoogle(e, tz)) });
      const json = (await res.json().catch(() => ({}))) as GEvent & { error?: { message?: string } };
      if (!res.ok || !json.id) throw new CalendarSyncError(`Google Calendar: ${json.error?.message ?? res.status}`);
      return { id: json.id, etag: json.etag ?? null };
    },
    async update(id, e) {
      const res = await call(`${base}/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(toGoogle(e, tz)) });
      if (res.status === 404 || res.status === 410) return null;
      const json = (await res.json().catch(() => ({}))) as GEvent & { error?: { message?: string } };
      if (!res.ok) throw new CalendarSyncError(`Google Calendar: ${json.error?.message ?? res.status}`);
      return { etag: json.etag ?? null };
    },
    async remove(id) {
      const res = await call(`${base}/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404 && res.status !== 410) throw new CalendarSyncError(`Google Calendar: delete failed (${res.status})`);
    },
  };
}

// ---- Microsoft Graph

type MsTime = { dateTime: string; timeZone: string };
type MsEvent = {
  id: string;
  "@removed"?: { reason: string };
  changeKey?: string;
  lastModifiedDateTime?: string;
  isCancelled?: boolean;
  subject?: string;
  bodyPreview?: string;
  body?: { contentType?: string; content?: string };
  location?: { displayName?: string };
  start?: MsTime;
  end?: MsTime;
  isAllDay?: boolean;
  type?: string; // singleInstance | occurrence | exception | seriesMaster
  seriesMasterId?: string;
  recurrence?: { pattern?: { type?: string; interval?: number } } | null;
};

/** Graph date-times come without an offset; we always ask for UTC (Prefer: outlook.timezone="UTC"). */
function msUtc(t: MsTime | undefined) {
  if (!t?.dateTime) return null;
  const iso = /[zZ]|[+-]\d\d:\d\d$/.test(t.dateTime) ? t.dateTime : `${t.dateTime.replace(/\.\d+$/, "")}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

const MS_PATTERN: Record<string, Recurrence> = { daily: "DAILY", weekly: "WEEKLY", absoluteMonthly: "MONTHLY", absoluteYearly: "YEARLY" };

export function fromGraph(m: MsEvent, tz: string): RemoteEvent | null {
  if (m["@removed"] || m.isCancelled) return { id: m.id, etag: m.changeKey ?? null, cancelled: true, updated: null, title: "", description: null, location: null, start: new Date(0), end: new Date(0), allDay: false, recurrence: "NONE", seriesId: m.seriesMasterId ?? null };
  let start = msUtc(m.start);
  let end = msUtc(m.end);
  if (!start || !end) return null;
  const allDay = !!m.isAllDay;
  if (allDay) {
    // All-day events are midnight-to-midnight in the event's own zone; keep the calendar dates.
    start = zonedToUtc(m.start!.dateTime.slice(0, 10), "00:00", tz);
    end = zonedToUtc(m.end!.dateTime.slice(0, 10), "00:00", tz);
  }
  if (end < start) end = start;
  const p = m.recurrence?.pattern;
  const recurrence = m.type === "seriesMaster" && p?.type && (p.interval ?? 1) === 1 ? (MS_PATTERN[p.type] ?? "NONE") : "NONE";
  return {
    id: m.id,
    etag: m.changeKey ?? null,
    cancelled: false,
    updated: m.lastModifiedDateTime ? new Date(m.lastModifiedDateTime) : null,
    title: (m.subject ?? "").trim().slice(0, 200) || "(No title)",
    description: (m.body?.contentType === "text" ? m.body.content : m.bodyPreview)?.slice(0, 5000) || null,
    location: m.location?.displayName?.slice(0, 300) || null,
    start,
    end,
    allDay,
    recurrence,
    seriesId: m.type === "occurrence" || m.type === "exception" ? (m.seriesMasterId ?? null) : null,
  };
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export function toGraph(e: LocalEvent, tz: string) {
  const body: Record<string, unknown> = {
    subject: e.title,
    body: { contentType: "text", content: e.description ?? "" },
    location: { displayName: e.location ?? "" },
    isAllDay: e.allDay,
  };
  const startKey = dayKey(e.start, tz);
  if (e.allDay) {
    let en = dayKey(e.end, tz);
    if (en <= startKey) en = addDaysKey(startKey, 1);
    body.start = { dateTime: `${startKey}T00:00:00`, timeZone: tz };
    body.end = { dateTime: `${en}T00:00:00`, timeZone: tz };
  } else {
    body.start = { dateTime: e.start.toISOString().replace("Z", ""), timeZone: "UTC" };
    body.end = { dateTime: (e.end > e.start ? e.end : e.start).toISOString().replace("Z", ""), timeZone: "UTC" };
  }
  if (PUSHABLE_FREQ.includes(e.recurrence)) {
    const [y, mo, d] = startKey.split("-").map(Number);
    const weekday = new Date(Date.UTC(y!, mo! - 1, d!)).getUTCDay();
    const pattern: Record<string, unknown> =
      e.recurrence === "DAILY"
        ? { type: "daily", interval: 1 }
        : e.recurrence === "WEEKLY"
          ? { type: "weekly", interval: 1, daysOfWeek: [WEEKDAYS[weekday]] }
          : e.recurrence === "MONTHLY"
            ? { type: "absoluteMonthly", interval: 1, dayOfMonth: d }
            : { type: "absoluteYearly", interval: 1, dayOfMonth: d, month: mo };
    body.recurrence = { pattern, range: { type: "noEnd", startDate: startKey } };
  } else body.recurrence = null;
  return body;
}

export function graphApi(token: string, tz: string, f: Fetch = fetch): CalendarApi {
  const G = "https://graph.microsoft.com/v1.0";
  const call = async (url: string, init: RequestInit = {}) => {
    const res = await f(url, {
      ...init,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", prefer: 'outlook.timezone="UTC", odata.maxpagesize=100, outlook.body-content-type="text"', ...(init.headers ?? {}) },
      cache: "no-store",
    });
    if (res.status === 401) throw new CalendarSyncError("Outlook access expired. Connect again.", true, 401);
    return res;
  };
  return {
    async listChanges(syncToken) {
      const events: RemoteEvent[] = [];
      let next: string | null;
      if (syncToken && syncToken.startsWith(`${G}/`)) next = syncToken;
      else {
        const u = new URL(`${G}/me/calendarView/delta`);
        u.searchParams.set("startDateTime", new Date(Date.now() - PAST_DAYS * 864e5).toISOString());
        u.searchParams.set("endDateTime", new Date(Date.now() + FUTURE_DAYS * 864e5).toISOString());
        next = u.toString();
      }
      for (let i = 0; i < MAX_PAGES && next; i++) {
        const res = await call(next);
        if (res.status === 410) throw new CalendarSyncError("SYNC_TOKEN_EXPIRED", false, 410);
        const json = (await res.json().catch(() => ({}))) as { value?: MsEvent[]; "@odata.nextLink"?: string; "@odata.deltaLink"?: string; error?: { code?: string; message?: string } };
        if (!res.ok) {
          if (/syncStateNotFound|resyncRequired/i.test(json.error?.code ?? "")) throw new CalendarSyncError("SYNC_TOKEN_EXPIRED", false, 410);
          throw new CalendarSyncError(`Outlook: ${json.error?.message ?? res.status}`, false, res.status >= 500 ? 502 : res.status);
        }
        for (const m of json.value ?? []) {
          const ev = fromGraph(m, tz);
          if (ev) events.push(ev);
        }
        if (json["@odata.deltaLink"]) return { events, nextSyncToken: json["@odata.deltaLink"] };
        next = json["@odata.nextLink"] ?? null;
      }
      return { events, nextSyncToken: null };
    },
    async create(e) {
      const res = await call(`${G}/me/events`, { method: "POST", body: JSON.stringify(toGraph(e, tz)) });
      const json = (await res.json().catch(() => ({}))) as MsEvent & { error?: { message?: string } };
      if (!res.ok || !json.id) throw new CalendarSyncError(`Outlook: ${json.error?.message ?? res.status}`);
      return { id: json.id, etag: json.changeKey ?? null };
    },
    async update(id, e) {
      const res = await call(`${G}/me/events/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(toGraph(e, tz)) });
      if (res.status === 404) return null;
      const json = (await res.json().catch(() => ({}))) as MsEvent & { error?: { message?: string } };
      if (!res.ok) throw new CalendarSyncError(`Outlook: ${json.error?.message ?? res.status}`);
      return { etag: json.changeKey ?? null };
    },
    async remove(id) {
      const res = await call(`${G}/me/events/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) throw new CalendarSyncError(`Outlook: delete failed (${res.status})`);
    },
  };
}
