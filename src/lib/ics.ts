// iCalendar (RFC 5545) export and import for calendar events.
// Pure functions shared by the download, the subscribe feed and the import route.
import { addDaysKey, dayKey, isValidTz, zonedToUtc } from "./time";

export type IcsRecurrence = "NONE" | "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";

export type IcsEvent = {
  id: string;
  title: string;
  description?: string | null;
  location?: string | null;
  start: Date;
  end: Date;
  allDay: boolean;
  recurrence: string;
  updatedAt?: Date;
};

export type ParsedIcsEvent = {
  uid: string | null;
  title: string;
  description: string | null;
  location: string | null;
  start: Date;
  end: Date;
  allDay: boolean;
  recurrence: IcsRecurrence;
  /** The source repeated in a way the app can't store (interval, end date, several days…); imported once. */
  simplified: boolean;
};

const FREQS: IcsRecurrence[] = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"];

// ---------- export ----------

export function escapeText(s: string) {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Folds a content line at 75 octets (RFC 5545 §3.1), never splitting a UTF-8 character. */
export function foldLine(line: string) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let curLen = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74; // continuation lines start with a space
    if (curLen + n > limit) {
      out.push(cur);
      cur = "";
      curLen = 0;
    }
    cur += ch;
    curLen += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const pad = (n: number) => String(n).padStart(2, "0");
export function utcStamp(d: Date) {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}
const dateValue = (key: string) => key.replace(/-/g, "");

export function buildIcs(events: IcsEvent[], opts: { tz: string; name?: string; now?: Date; host?: string }) {
  const now = opts.now ?? new Date();
  const host = opts.host ?? "mydiary";
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MyDiary//Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(opts.name ?? "My Diary")}`,
    `X-WR-TIMEZONE:${opts.tz}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${e.id}@${host}`, `DTSTAMP:${utcStamp(e.updatedAt ?? now)}`);
    if (e.allDay) {
      const s = dayKey(e.start, opts.tz);
      let en = dayKey(e.end, opts.tz);
      if (en <= s) en = addDaysKey(s, 1); // DTEND is exclusive for dates
      lines.push(`DTSTART;VALUE=DATE:${dateValue(s)}`, `DTEND;VALUE=DATE:${dateValue(en)}`);
    } else {
      lines.push(`DTSTART:${utcStamp(e.start)}`, `DTEND:${utcStamp(e.end.getTime() > e.start.getTime() ? e.end : e.start)}`);
    }
    lines.push(`SUMMARY:${escapeText(e.title)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
    if (FREQS.includes(e.recurrence as IcsRecurrence)) lines.push(`RRULE:FREQ=${e.recurrence}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

// ---------- import ----------

type Prop = { name: string; params: Record<string, string>; value: string };

export function unescapeText(s: string) {
  return s.replace(/\\([\\;,nN])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

export function parseProp(line: string): Prop | null {
  let inQuote = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ":" && !inQuote) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const [rawName, ...rawParams] = line.slice(0, colon).split(";");
  const params: Record<string, string> = {};
  for (const p of rawParams) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: (rawName ?? "").toUpperCase(), params, value: line.slice(colon + 1) };
}

/** Parses a DATE or DATE-TIME value. Floating times and unknown TZIDs use the person's timezone. */
export function parseIcsDate(p: Prop, tz: string): { date: Date; allDay: boolean } | null {
  const v = p.value.trim();
  const dm = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (dm || p.params.VALUE === "DATE") {
    if (!dm) return null;
    const key = `${dm[1]}-${dm[2]}-${dm[3]}`;
    return { date: zonedToUtc(key, "00:00", tz), allDay: true };
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(v);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (z) return { date: new Date(Date.UTC(+y!, +mo! - 1, +d!, +h!, +mi!, +(s ?? 0))), allDay: false };
  const zone = p.params.TZID && isValidTz(p.params.TZID) ? p.params.TZID : tz;
  const base = zonedToUtc(`${y}-${mo}-${d}`, `${h}:${mi}`, zone);
  return { date: new Date(base.getTime() + +(s ?? 0) * 1000), allDay: false };
}

/** ISO 8601 duration as used by iCalendar (P1D, PT1H30M, P2W). */
export function parseDuration(v: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return null;
  const [, sign, w, d, h, mi, s] = m;
  const ms = ((+(w ?? 0) * 7 + +(d ?? 0)) * 86400 + +(h ?? 0) * 3600 + +(mi ?? 0) * 60 + +(s ?? 0)) * 1000;
  return sign === "-" ? -ms : ms;
}

export function parseRrule(v: string): { recurrence: IcsRecurrence; simplified: boolean } {
  const parts = Object.fromEntries(
    v.split(";").map((kv) => {
      const [k, val] = kv.split("=");
      return [(k ?? "").toUpperCase(), (val ?? "").toUpperCase()];
    }),
  );
  const freq = parts.FREQ as IcsRecurrence;
  if (!FREQS.includes(freq)) return { recurrence: "NONE", simplified: true };
  const extra = Object.keys(parts).filter((k) => k !== "FREQ" && k !== "WKST" && !(k === "INTERVAL" && parts.INTERVAL === "1"));
  // BYDAY with a single day on a weekly rule matches what the app stores (the start's weekday).
  const plainWeekly = freq === "WEEKLY" && extra.length === 1 && extra[0] === "BYDAY" && !parts.BYDAY!.includes(",");
  if (extra.length && !plainWeekly) return { recurrence: "NONE", simplified: true };
  return { recurrence: freq, simplified: false };
}

const MAX_TITLE = 200;
const MAX_DESC = 5000;
const MAX_LOC = 300;

export function parseIcs(text: string, tz: string, limit = 1000): { events: ParsedIcsEvent[]; skipped: number } {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const events: ParsedIcsEvent[] = [];
  let skipped = 0;
  const stack: string[] = [];
  let cur: Prop[] | null = null;

  for (const line of lines) {
    if (!line.trim()) continue;
    const p = parseProp(line);
    if (!p) continue;
    if (p.name === "BEGIN") {
      const comp = p.value.trim().toUpperCase();
      stack.push(comp);
      if (comp === "VEVENT") cur = [];
      continue;
    }
    if (p.name === "END") {
      const comp = stack.pop();
      if (comp === "VEVENT" && cur) {
        const ev = toEvent(cur, tz);
        if (ev && events.length < limit) events.push(ev);
        else skipped++;
        cur = null;
      }
      continue;
    }
    if (cur && stack[stack.length - 1] === "VEVENT") cur.push(p);
  }
  return { events, skipped };
}

function toEvent(props: Prop[], tz: string): ParsedIcsEvent | null {
  const get = (n: string) => props.find((p) => p.name === n);
  if (get("RECURRENCE-ID")) return null; // a changed copy of one occurrence of a repeating event
  if (get("STATUS")?.value.trim().toUpperCase() === "CANCELLED") return null;
  const dtstart = get("DTSTART");
  const start = dtstart && parseIcsDate(dtstart, tz);
  if (!start) return null;
  let end: Date | null = null;
  const dtend = get("DTEND");
  if (dtend) end = parseIcsDate(dtend, tz)?.date ?? null;
  if (!end) {
    const dur = get("DURATION");
    const ms = dur ? parseDuration(dur.value) : null;
    end = new Date(start.date.getTime() + (ms ?? (start.allDay ? 86400000 : 0)));
  }
  if (end.getTime() < start.date.getTime()) end = start.date;
  if (start.allDay && end.getTime() === start.date.getTime()) end = new Date(start.date.getTime() + 86400000);
  const rr = get("RRULE");
  const { recurrence, simplified } = rr ? parseRrule(rr.value) : { recurrence: "NONE" as const, simplified: false };
  const text = (n: string, max: number) => {
    const v = get(n)?.value;
    return v ? unescapeText(v).trim().slice(0, max) || null : null;
  };
  return {
    uid: get("UID")?.value.trim() || null,
    title: text("SUMMARY", MAX_TITLE) ?? "(No title)",
    description: text("DESCRIPTION", MAX_DESC),
    location: text("LOCATION", MAX_LOC),
    start: start.date,
    end,
    allDay: start.allDay,
    recurrence,
    simplified,
  };
}
