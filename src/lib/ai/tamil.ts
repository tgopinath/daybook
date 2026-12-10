// Tamil + Tanglish (romanised Tamil) date/time understanding for Quick Capture.
//
// A pre-processing layer in front of chrono-node: it finds Tamil date and time
// phrases ("naalai kaalai 9 mani", "இன்று மாலை 6 மணிக்கு", "aduththa vaaram",
// "ovvoru maasam 5 thethi") and rewrites them as plain English phrases chrono
// already understands ("tomorrow at 09:00", "every month on 2026-12-05"). Every
// other word is left exactly as typed, so the rest becomes the title.
//
// Pure and dependency-free so it runs on the client (live preview) and the server.

import { addDaysKey, dayKey } from "../time";

export interface TamilNormalized {
  /** The text with Tamil date/time phrases replaced by English ones (unchanged when nothing matched). */
  text: string;
  /** True when at least one Tamil / Tanglish date or time phrase was understood. */
  tamil: boolean;
  /** The original phrases that were understood, for highlighting in the preview. */
  matched: string[];
  /** The English phrases that were put in their place. */
  generated: string[];
}

/* ------------------------------------------------------------------ */
/* Spelling folding                                                    */
/* ------------------------------------------------------------------ */

/**
 * Folds the many ways Tamil gets romanised onto one key: lower-case, drop
 * punctuation, zh→z, dh→d, th→t, sh→s, double letters collapsed ("naalaikku" →
 * "nalaiku", "aduththa" → "aduta"). Dictionary words go through the same fold.
 */
export function foldTanglish(word: string): string {
  return word
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/zh/g, "z")
    .replace(/dh/g, "d")
    .replace(/th/g, "t")
    .replace(/sh/g, "s")
    .replace(/(.)\1+/g, "$1");
}

type Day = "today" | "tomorrow" | "yesterday" | "dayafter";
type Tod = "morning" | "noon" | "afternoon" | "evening" | "night";
type Unit = "day" | "week" | "month" | "year";

/** Builds a lookup from folded Tanglish spellings plus exact Tamil-script spellings. */
function dict<T>(entries: [T, string[], string[]][]): Map<string, T> {
  const m = new Map<string, T>();
  for (const [value, latin, tamil] of entries) {
    for (const w of latin) m.set(foldTanglish(w), value);
    for (const w of tamil) m.set(w, value);
  }
  return m;
}

const DAYS = dict<Day>([
  [
    "today",
    ["indru", "inru", "indraiku", "indraikku", "indaiku", "inniki", "inniku", "innikki", "innaiku", "innaikku", "innaikki", "innaike", "inaiku", "inaikku", "inneki", "inneku", "indrikku", "indriku"],
    ["இன்று", "இன்னைக்கு", "இன்றைக்கு", "இன்னிக்கு", "இண்ணைக்கு"],
  ],
  [
    "tomorrow",
    ["naalai", "nalai", "naalaikku", "naalaiku", "nalaiku", "nalaikku", "naalaikki", "nalaiki", "naalaike", "nalaike", "naalakku", "nalaku", "naliku", "nalikku", "naliki", "naleku", "nalekku", "naalekki", "marunaal", "marunal"],
    ["நாளை", "நாளைக்கு", "நாளைக்கி", "மறுநாள்"],
  ],
  [
    "yesterday",
    ["nethu", "nettu", "neththu", "netthu", "nethiku", "nethikku", "nethikki", "netru", "netraiku", "netraikku", "naethu", "nethiki"],
    ["நேற்று", "நேத்து", "நேற்றைக்கு", "நேத்திக்கு"],
  ],
  [
    "dayafter",
    ["naalanniki", "naalanniku", "nalanniki", "nalaniku", "naalannaikku", "nalannaiku", "naalanaiku", "naalamarunaal", "nalamarunal"],
    ["நாளன்னைக்கு", "நாளமறுநாள்", "நாளைமறுநாள்"],
  ],
]);

// "strong" spellings are unmistakably time words; "weak" ones (kaalai = bull,
// malai = mountain, iravu) only count next to another date/time word.
const TODS = dict<Tod>([
  ["morning", ["kaalaila", "kaalaile", "kalaila", "kaalaiyil", "kaalayila", "kaalaiyila", "kaalaiyile", "kaalambara", "vidiyakaalai", "vidiyarkaalai"], ["காலையில்", "காலைல", "காலையிலே", "விடியற்காலை", "அதிகாலை"]],
  ["noon", ["madhiyam", "mathiyam", "madhyam", "madhiyanam", "mathiyanam", "maththiyaanam", "madhyanam", "madhiyamla", "madhiyathula", "madhiyathil", "uchi"], ["மதியம்", "மதியத்தில்", "மத்தியானம்", "மதியம்"]],
  ["afternoon", ["pirpagal", "pirpakal", "pinmathiyam", "pinmadhiyam"], ["பிற்பகல்"]],
  ["evening", ["saayankaalam", "saayangaalam", "sayankalam", "sayangalam", "saayangalam", "saayanthiram", "sayanthiram", "saayandhiram", "saanthiram", "saayankaalathula", "saayangaalathil", "maalaila", "maalaile", "maalaiyil", "malaila", "maalayila", "maalaiyila"], ["மாலையில்", "மாலைல", "சாயங்காலம்", "சாயந்திரம்", "சாயங்காலத்தில்"]],
  ["night", ["raathiri", "rathiri", "raatri", "ratri", "raathri", "rathri", "raththiri", "raathirila", "rathirila", "raathiriyil", "iravula", "iravil", "iravile"], ["இரவில்", "ராத்திரி", "ராத்திரியில்", "இராத்திரி", "ராத்திரில", "இராத்திரியில்"]],
]);
const WEAK_TODS = dict<Tod>([
  ["morning", ["kaalai", "kalai"], ["காலை"]],
  ["evening", ["maalai", "malai"], ["மாலை"]],
  ["night", ["iravu", "irvu"], ["இரவு"]],
]);

const MANI = new Set([...["mani", "manikku", "maniku", "manikki", "maniki", "manike", "manikke", "manikellam", "manivaakil", "manivakkil", "manila"].map(foldTanglish), "மணி", "மணிக்கு", "மணிக்கி", "மணிவாக்கில்"]);
const KU = new Set(["ku", "kku", "ki", "க்கு", "கு"]);
const ARAI = new Set([...["arai", "arae", "arara"].map(foldTanglish), "அரை"]);
const NIMISHAM = new Set([...["nimisham", "nimishum", "nimidam", "nimidum", "nimisam", "nimisa", "minute", "minutes", "mins", "min"].map(foldTanglish), "நிமிடம்", "நிமிஷம்"]);
const NERAM = new Set([...["neram", "nerathukku", "nerathuku", "nerathukk", "nerathuke"].map(foldTanglish), "நேரம்", "நேரத்துக்கு", "நேரத்திற்கு"]);

const UNITS = dict<Unit>([
  ["day", ["naal", "naalum", "nal", "naalil", "naalla"], ["நாள்", "நாளும்", "நாளில்"]],
  ["week", ["vaaram", "varam", "vaarum", "vaaram", "vaarathula", "varathula", "vaarathil", "vaaramla"], ["வாரம்", "வாரத்தில்", "வாரத்துல"]],
  ["month", ["maasam", "masam", "maatham", "matham", "maadham", "madham", "maasathula", "masathula", "maasathil", "maathathil"], ["மாதம்", "மாசம்", "மாதத்தில்", "மாசத்துல"]],
  ["year", ["varusham", "varusam", "varudam", "varudham", "varasham", "varushathula", "aandu"], ["வருடம்", "வருஷம்", "ஆண்டு", "வருடத்தில்"]],
]);

const NEXT = new Set([...["aduththa", "adutha", "adutta", "aduta", "aduthu", "adtha", "adutha", "agala"].map(foldTanglish), "அடுத்த"]);
const THIS = new Set([...["indha", "intha", "inda", "inta", "inth", "vara", "varra", "varum", "varuvadhu"].map(foldTanglish), "இந்த", "வரும்", "வர்ற"]);
const EVERY = new Set([...["ovvoru", "ovoru", "ovvaru", "ovvroo", "ovvuru", "ovorru"].map(foldTanglish), "ஒவ்வொரு"]);
const DAILY = new Set([...["dhinamum", "thinamum", "dinamum", "tinamum", "dhinasari", "thinasari", "dinasari", "naaldhorum", "naalthorum", "dhenamum"].map(foldTanglish), "தினமும்", "தினசரி", "நாள்தோறும்"]);
const AFTER = new Set([...["kalichu", "kazhichu", "kazhithu", "kalithu", "kazhichi", "kalichi", "kazhiththu", "apram", "aprom", "appuram", "piragu", "piraku"].map(foldTanglish), "கழித்து", "கழிச்சு", "அப்புறம்", "பிறகு"]);
const KIZHAMAI = new Set([...["kizhamai", "kilamai", "kizamai", "kelamai", "kezhamai", "kizhamay", "kizhamaiyanru", "kizhamaiku", "kizhamaikku", "kilamaiku", "kizhamaiyandru"].map(foldTanglish), "கிழமை", "கிழமையன்று", "கிழமைக்கு"]);
const ANRU = new Set([...["anru", "andru", "annaiku", "annaikku", "annikku", "anniki"].map(foldTanglish), "அன்று", "அன்னைக்கு"]);
const THETHI = new Set([...["thethi", "theti", "thedhi", "thethiyanru", "thethiku", "thethikku", "thethila", "thethiyila", "date", "tharikh"].map(foldTanglish), "தேதி", "தேதிக்கு", "தேதியன்று", "தேதியில்"]);
const AM = new Set(["am", "aam"]); // "9-am thethi" (9th)

const WEEKDAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
// [day index, Tanglish stems, Tamil stems]. Stems may carry "kizhamai" glued on.
const WEEKDAYS: [number, string[], string[]][] = [
  [0, ["nyayiru", "gnayiru", "nyaayiru", "gnaayiru", "nayiru", "naayiru", "nyayitru", "gnayitru", "nyaayitru", "gnaayitru", "nyayiri"], ["ஞாயிறு", "ஞாயிற்று", "ஞாயிற்றுக்கிழமை"]],
  [1, ["thingal", "thingat", "thinkal", "tingal", "thingala", "thinga"], ["திங்கள்", "திங்கட்", "திங்கட்கிழமை", "திங்கள்கிழமை"]],
  [2, ["sevvaai", "sevvai", "sevvay", "chevvai", "chevvaai", "sevai", "sevvaay"], ["செவ்வாய்", "செவ்வாய்க்கிழமை"]],
  [3, ["budhan", "budan", "puthan", "pudhan", "budhun", "buthan"], ["புதன்", "புதன்கிழமை"]],
  [4, ["vyazhan", "viyazhan", "vyaazhan", "viyaazhan", "vyalan", "viyalan", "vyaalan", "vyazhakkizhamai", "viyaza", "vyaza", "vyazha", "viyazha", "vyazhak", "viyazhak"], ["வியாழன்", "வியாழக்கிழமை", "வியாழ"]],
  [5, ["velli", "veli", "vellik"], ["வெள்ளி", "வெள்ளிக்கிழமை"]],
  [6, ["sani", "shani", "chani", "sanik", "sanni"], ["சனி", "சனிக்கிழமை"]],
];
const KIZHAMAI_GLUE = ["kizhamai", "kilamai", "kizamai", "kkizhamai", "kkilamai", "kelamai", "kizhamaiku", "kizhamaikku", "kizhamaiyanru"].map(foldTanglish);
const TAMIL_KIZHAMAI_GLUE = ["க்கிழமை", "கிழமை", "ட்கிழமை", "க்கிழமைக்கு", "கிழமைக்கு", "க்கிழமையன்று", "கிழமையன்று"];

/** → [dayIndex, hasKizhamai] for a weekday token, else null. */
function weekdayOf(token: string): [number, boolean] | null {
  const f = foldTanglish(token);
  for (const [i, latin, tamil] of WEEKDAYS) {
    for (const w of tamil) {
      if (token === w) return [i, /கிழமை/.test(w)];
      for (const g of TAMIL_KIZHAMAI_GLUE) if (token === w + g) return [i, true];
    }
    if (!f) continue;
    for (const w of latin) {
      const s = foldTanglish(w);
      if (f === s) return [i, false];
      for (const g of KIZHAMAI_GLUE) if (f === s + g || f === s + g.slice(1)) return [i, true];
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Numbers                                                             */
/* ------------------------------------------------------------------ */

const NUMBER_WORDS = dict<number>([
  [1, ["onnu", "ondru", "oru", "onru"], ["ஒன்று", "ஒரு"]],
  [2, ["rendu", "irandu", "randu", "erandu"], ["இரண்டு", "ரெண்டு"]],
  [3, ["moonu", "moondru", "munu", "moonru"], ["மூன்று", "மூணு"]],
  [4, ["naalu", "naangu", "nalu", "nangu"], ["நான்கு", "நாலு"]],
  [5, ["anju", "aindhu", "ainthu", "aindu"], ["ஐந்து", "அஞ்சு"]],
  [6, ["aaru", "aru"], ["ஆறு"]],
  [7, ["ezhu", "elu", "yezhu"], ["ஏழு"]],
  [8, ["ettu", "yettu"], ["எட்டு"]],
  [9, ["onbadhu", "ombodhu", "onbathu", "ombadhu", "ombothu"], ["ஒன்பது"]],
  [10, ["paththu", "pathu", "padhu"], ["பத்து"]],
  [11, ["padhinonnu", "pathinonnu", "padhinondru", "pathinoru"], ["பதினொன்று", "பதினொரு"]],
  [12, ["pannendu", "panirandu", "panniranndu", "pannirendu", "pannandu"], ["பன்னிரண்டு", "பன்னெண்டு"]],
]);

const TAMIL_DIGITS = "௦௧௨௩௪௫௬௭௮௯";
const toAsciiDigits = (s: string) => s.replace(/[௦-௯]/g, (d) => String(TAMIL_DIGITS.indexOf(d)));

/** "9", "9:30", "9.30", "6-30" → [h, m]. */
function clockOf(token: string): [number, number] | null {
  const m = toAsciiDigits(token).match(/^(\d{1,2})(?:[:.](\d{2}))?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (h > 23 || min > 59) return null;
  return [h, min];
}

/* ------------------------------------------------------------------ */
/* Tokens                                                              */
/* ------------------------------------------------------------------ */

const TAMIL_CHAR = /[஀-௿]/;
const EDGE_PUNCT = /^[\s"'“”‘’()[\]{}<>,;:!?.]+|[\s"'“”‘’()[\]{}<>,;:!?.]+$/g;

interface Tok {
  raw: string; // as typed
  core: string; // without edge punctuation (Tamil script kept as is)
  fold: string; // folded Tanglish key
  used: boolean;
}

function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  for (const raw of text.split(/\s+/).filter(Boolean)) {
    // Split a number glued to a Tamil word: "9mani", "6மணிக்கு", "9-mani", "5thethi".
    // "9am", "2nd", "5kg" stay whole; "9mani" and "15-am" (the 15th) are split.
    const glued = toAsciiDigits(raw).match(/^(\d{1,2}(?:[:.]\d{2})?)(-?)([A-Za-z஀-௿].*)$/);
    if (glued && (glued[2] || !/^(?:am|pm|a\.m\.?|p\.m\.?|st|nd|rd|th|h|hrs?|hours?|mins?|minutes?|k|kg|l|ml|g)$/i.test(glued[3]!))) {
      out.push(mk(glued[1]!), mk(glued[3]!));
    } else out.push(mk(raw));
  }
  return out;
}

function mk(raw: string): Tok {
  const core = raw.replace(EDGE_PUNCT, "");
  return { raw, core, fold: TAMIL_CHAR.test(core) ? core : foldTanglish(core), used: false };
}

const look = <T>(m: Map<string, T>, t: Tok | undefined): T | undefined => (t && !t.used ? m.get(t.fold) ?? m.get(t.core) : undefined);
const inSet = (s: Set<string>, t: Tok | undefined) => !!t && !t.used && (s.has(t.fold) || s.has(t.core));

/** A plain count ("5", "௫", "anju") for "N naal kalichu" and "N thethi". */
function countAt(toks: Tok[], i: number, max: number): number | null {
  const t = toks[i];
  if (!t || t.used) return null;
  const m = toAsciiDigits(t.core).match(/^(\d{1,3})$/);
  const n = m ? Number(m[1]) : (look(NUMBER_WORDS, t) ?? null);
  return n && n >= 1 && n <= max ? n : null;
}

/** A clock time or a Tamil number word just before "mani". */
function hourAt(toks: Tok[], i: number): [number, number] | null {
  const t = toks[i];
  if (!t || t.used) return null;
  const c = clockOf(t.core);
  if (c) return c;
  const n = look(NUMBER_WORDS, t);
  return n ? [n, 0] : null;
}

/* ------------------------------------------------------------------ */
/* Time-of-day → 24h                                                   */
/* ------------------------------------------------------------------ */

/** Applies a Tamil time-of-day word to a 12-hour clock reading. */
export function applyTimeOfDay(h: number, tod: Tod | null): number {
  if (h > 12 || !tod) return h === 24 ? 0 : h;
  switch (tod) {
    case "morning":
      return h === 12 ? 12 : h; // kaalai 12 is noon in practice
    case "noon":
    case "afternoon":
      return h === 12 || h >= 9 ? h : h + 12; // madhiyam 1–8 → 13–20, 11 stays 11
    case "evening":
      return h === 12 ? 12 : h + 12;
    case "night":
      if (h === 12) return 24; // raathiri 12 mani → end of the day (23:59)
      return h >= 5 ? h + 12 : h; // iravu 9 → 21:00, raathiri 2 → 02:00
  }
}

const TOD_DEFAULT: Record<Tod, string> = { morning: "09:00", noon: "12:00", afternoon: "14:00", evening: "18:00", night: "20:00" };

const pad = (n: number) => String(n).padStart(2, "0");

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

interface Found {
  /** Index of the first token of the phrase; the English text is placed there. */
  at: number;
  english: string;
  original: string[];
}

/**
 * Rewrites Tamil / Tanglish date and time phrases into English for chrono.
 * `now` and `tz` are needed only for "N thethi" (day of month), which is
 * resolved to an explicit date.
 */
export function normalizeTamil(text: string, now: Date = new Date(), tz = "UTC"): TamilNormalized {
  const none: TamilNormalized = { text, tamil: false, matched: [], generated: [] };
  if (!text.trim()) return none;
  const toks = tokenize(text);
  const found: Found[] = [];
  const use = (...idx: number[]) => {
    for (const i of idx) toks[i]!.used = true;
    return idx.map((i) => toks[i]!.core);
  };

  let day: { value: Day | "weekday"; weekday?: number; mod?: "next" | "this"; at: number; original: string[] } | null = null;
  let tod: { value: Tod; at: number; original: string[]; weak: boolean } | null = null;
  let clock: { h: number; m: number; at: number; original: string[] } | null = null;
  let recur: { english: string; at: number; original: string[] } | null = null;
  let relative: { english: string; at: number; original: string[] } | null = null;
  let thethi: { n: number; nextMonth: boolean; at: number; original: string[] } | null = null;
  let unitPhrase: { english: string; at: number; original: string[] } | null = null;

  // Pass 1: recurrence ("ovvoru maasam", "dhinamum", "ovvoru velli", "ovvoru 2 mani neram").
  for (let i = 0; i < toks.length && !recur; i++) {
    if (inSet(DAILY, toks[i])) {
      recur = { english: "every day", at: i, original: use(i) };
    } else if (inSet(EVERY, toks[i])) {
      const unit = look(UNITS, toks[i + 1]);
      const wd = toks[i + 1] && !toks[i + 1]!.used ? weekdayOf(toks[i + 1]!.core) : null;
      const hrs = hourAt(toks, i + 1);
      if (unit) {
        recur = { english: `every ${unit}`, at: i, original: use(i, i + 1) };
      } else if (wd) {
        const extra = inSet(KIZHAMAI, toks[i + 2]) ? [i + 2] : [];
        recur = { english: `every ${WEEKDAY_NAMES[wd[0]]}`, at: i, original: use(i, i + 1, ...extra) };
      } else if (hrs && inSet(MANI, toks[i + 2]) && inSet(NERAM, toks[i + 3])) {
        recur = { english: `every ${hrs[0]} hours`, at: i, original: use(i, i + 1, i + 2, i + 3) };
      }
    } else if (toks[i]!.fold === foldTanglish("maasa") || toks[i]!.core === "மாச") {
      if (look(UNITS, toks[i + 1]) === "month") recur = { english: "every month", at: i, original: use(i, i + 1) };
    }
  }

  // Pass 2: "N naal/vaaram/maasam kalichu" → "in N days/weeks/months".
  for (let i = 0; i < toks.length - 2 && !relative; i++) {
    const n = countAt(toks, i, 365);
    const unit = look(UNITS, toks[i + 1]);
    if (n && unit && inSet(AFTER, toks[i + 2])) {
      relative = { english: `in ${n} ${unit}${n === 1 ? "" : "s"}`, at: i, original: use(i, i + 1, i + 2) };
    }
  }

  // Pass 3: "N thethi" / "N-am thethi" (day of the month), optionally after "aduththa maasam".
  for (let i = 0; i < toks.length && !thethi; i++) {
    const n = countAt(toks, i, 31);
    if (!n) continue;
    const j = inSet(AM, toks[i + 1]) ? i + 2 : i + 1;
    if (!inSet(THETHI, toks[j])) continue;
    const idx = j === i + 2 ? [i, i + 1, j] : [i, j];
    let nextMonth = false;
    // "aduththa maasam 5 thethi" or "5 thethi aduththa maasam"
    const before = i >= 2 && inSet(NEXT, toks[i - 2]) && look(UNITS, toks[i - 1]) === "month";
    const after = inSet(NEXT, toks[j + 1]) && look(UNITS, toks[j + 2]) === "month";
    if (before) idx.unshift(i - 2, i - 1);
    else if (look(UNITS, toks[i - 1]) === "month" && !inSet(EVERY, toks[i - 2])) idx.unshift(i - 1); // "maasam 15 thethi"
    if (after) idx.push(j + 1, j + 2);
    nextMonth = before || after;
    thethi = { n, nextMonth, at: Math.min(...idx), original: use(...idx) };
  }

  // Pass 4: day words, modifiers + weekday / unit.
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!;
    if (t.used) continue;
    // naalai marunaal / naalai maru naal → day after tomorrow
    if (look(DAYS, t) === "tomorrow" && /^(?:nalai|நாளை)/.test(t.fold)) {
      const n1 = toks[i + 1];
      if (n1 && !n1.used && (n1.fold === "marunal" || n1.core === "மறுநாள்")) {
        day ??= { value: "dayafter", at: i, original: use(i, i + 1) };
        continue;
      }
      if (n1 && !n1.used && (n1.fold === "maru" || n1.core === "மறு") && look(UNITS, toks[i + 2]) === "day") {
        day ??= { value: "dayafter", at: i, original: use(i, i + 1, i + 2) };
        continue;
      }
    }
    const d = look(DAYS, t);
    if (d && !day) {
      const extra = inSet(ANRU, toks[i + 1]) ? [i + 1] : [];
      day = { value: d, at: i, original: use(i, ...extra) };
      continue;
    }
    const isNext = inSet(NEXT, t);
    const isThis = !isNext && inSet(THIS, t);
    if (isNext || isThis) {
      const unit = look(UNITS, toks[i + 1]);
      const wd = toks[i + 1] && !toks[i + 1]!.used ? weekdayOf(toks[i + 1]!.core) : null;
      if (unit && !unitPhrase && !day) {
        if (unit === "day") {
          // aduththa naal = the next day
          if (isNext) day = { value: "tomorrow", at: i, original: use(i, i + 1) };
        } else if (isNext) {
          unitPhrase = { english: `next ${unit}`, at: i, original: use(i, i + 1) };
        } else {
          // "indha vaaram / maasam / varusham" → by the end of it.
          unitPhrase = { english: endOf(unit, now, tz), at: i, original: use(i, i + 1) };
        }
        continue;
      }
      if (wd && !day) {
        const extra = [inSet(KIZHAMAI, toks[i + 2]) ? i + 2 : -1, inSet(ANRU, toks[i + 2]) || inSet(ANRU, toks[i + 3]) ? (inSet(ANRU, toks[i + 2]) ? i + 2 : i + 3) : -1].filter((x) => x >= 0);
        day = { value: "weekday", weekday: wd[0], mod: isNext ? "next" : "this", at: i, original: use(i, i + 1, ...extra) };
        continue;
      }
    }
  }

  // Pass 5: clock times: "9 mani", "9:30 mani", "9 arai mani", "9 mani 15 nimisham", "6 மணிக்கு".
  for (let i = 0; i < toks.length && !clock; i++) {
    const hm = hourAt(toks, i);
    if (!hm) continue;
    let j = i + 1;
    let half = false;
    if (inSet(ARAI, toks[j])) {
      half = true;
      j++;
    }
    if (!inSet(MANI, toks[j])) continue;
    const idx = [i, ...(half ? [i + 1] : []), j];
    let minutes = hm[1] + (half ? 30 : 0);
    if (inSet(KU, toks[j + 1])) idx.push(++j);
    if (!half && inSet(ARAI, toks[j + 1])) {
      minutes = 30;
      idx.push(++j);
    } else {
      const mins = clockOf(toks[j + 1]?.core ?? "");
      if (mins && mins[1] === 0 && mins[0] < 60 && inSet(NIMISHAM, toks[j + 2])) {
        minutes = mins[0];
        idx.push(j + 1, j + 2);
      }
    }
    if (hm[0] > 23 || minutes > 59) continue;
    clock = { h: hm[0], m: minutes, at: i, original: use(...idx) };
  }

  // Pass 6: time of day words.
  for (let i = 0; i < toks.length && !tod; i++) {
    const strong = look(TODS, toks[i]);
    const weak = strong ? undefined : look(WEAK_TODS, toks[i]);
    if (strong || weak) tod = { value: (strong ?? weak)!, at: i, original: [toks[i]!.core], weak: !strong };
  }
  // A bare number right after a time-of-day word: "maalai 6", "kaalai 9.30".
  if (tod && !clock) {
    const c = clockOf(toks[tod.at + 1]?.core ?? "");
    if (c && c[0] >= 1 && c[0] <= 12 && !toks[tod.at + 1]!.used) clock = { h: c[0], m: c[1], at: tod.at, original: use(tod.at + 1) };
  }

  // Pass 7: weekdays without a modifier ("velli kizhamai", "வெள்ளிக்கிழமை", or next to other date/time words).
  const hasContext = () => !!(day || clock || recur || relative || thethi || unitPhrase || (tod && !tod.weak));
  for (let i = 0; i < toks.length && !day; i++) {
    const t = toks[i]!;
    if (t.used) continue;
    const wd = weekdayOf(t.core);
    if (!wd) continue;
    const kiz = inSet(KIZHAMAI, toks[i + 1]);
    const anru = inSet(ANRU, toks[i + (kiz ? 2 : 1)]);
    if (!(wd[1] || kiz || anru || hasContext())) continue;
    const idx = [i, ...(kiz ? [i + 1] : []), ...(anru ? [i + (kiz ? 2 : 1)] : [])];
    day = { value: "weekday", weekday: wd[0], at: i, original: use(...idx) };
  }

  // Weak time-of-day words count only next to another date/time phrase.
  if (tod && tod.weak && !(day || clock || recur || relative || thethi || unitPhrase)) tod = null;
  if (tod) toks[tod.at]!.used = true;

  // Assemble the English phrases.
  if (recur) found.push({ at: recur.at, english: recur.english, original: recur.original });
  if (relative) found.push({ at: relative.at, english: relative.english, original: relative.original });
  if (unitPhrase) found.push({ at: unitPhrase.at, english: unitPhrase.english, original: unitPhrase.original });
  if (thethi) {
    const today = dayKey(now, tz);
    const [y, mo, d] = today.split("-").map(Number) as [number, number, number];
    let year = y;
    let month = mo; // 1-based
    if (thethi.nextMonth || thethi.n < d) month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    found.push({ at: thethi.at, english: `${year}-${pad(month)}-${pad(Math.min(thethi.n, last))}`, original: thethi.original });
  }

  let dayEnglish: string | null = null;
  if (day) {
    if (day.value === "weekday") dayEnglish = `${day.mod === "next" ? "next " : day.mod === "this" ? "this " : ""}${WEEKDAY_NAMES[day.weekday!]}`;
    else dayEnglish = day.value === "dayafter" ? "the day after tomorrow" : day.value;
  }
  let timeEnglish: string | null = null;
  if (clock) {
    const h = applyTimeOfDay(clock.h, tod?.value ?? null);
    timeEnglish = h === 24 ? "at 23:59" : `at ${pad(h)}:${pad(clock.m)}`;
  } else if (tod) {
    // Same defaults as the English parser (morning 09:00, evening 18:00, night 20:00).
    timeEnglish = `at ${TOD_DEFAULT[tod.value]}`;
  }

  if (dayEnglish || timeEnglish) {
    const ats = [day?.at, clock?.at, tod?.at].filter((x): x is number => x !== undefined);
    const at = Math.min(...ats);
    const english = [dayEnglish, timeEnglish].filter(Boolean).join(" ");
    const original = [...(day?.original ?? []), ...(tod ? tod.original : []), ...(clock?.original ?? [])];
    found.push({ at, english, original: orderByPosition(text, original) });
  }

  if (!found.length) return none;

  // Rebuild: each phrase's English goes where its first token was; other used tokens vanish.
  const byAt = new Map<number, string[]>();
  for (const f of found) byAt.set(f.at, [...(byAt.get(f.at) ?? []), f.english]);
  const out: string[] = [];
  toks.forEach((t, i) => {
    const eng = byAt.get(i);
    if (eng) out.push(...eng);
    if (!t.used) out.push(t.raw);
    else {
      // Keep punctuation that followed a consumed word ("naalai, ..." → "tomorrow, ...").
      const tail = t.raw.match(/[,;:]+$/)?.[0];
      if (tail && !eng) out.push(tail);
    }
  });

  const generated = found.map((f) => f.english);
  const matched = found.map((f) => f.original.join(" "));
  return { text: out.join(" "), tamil: true, matched, generated };
}

/** Last day of this week (Sunday), month or year, as yyyy-MM-dd for chrono. */
function endOf(unit: Exclude<Unit, "day">, now: Date, tz: string): string {
  const today = dayKey(now, tz);
  const [y, m] = today.split("-").map(Number) as [number, number];
  if (unit === "year") return `${y}-12-31`;
  if (unit === "month") return `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
  const wd = new Date(`${today}T00:00:00Z`).getUTCDay();
  return addDaysKey(today, (7 - wd) % 7);
}

function orderByPosition(text: string, words: string[]) {
  return [...new Set(words)].sort((a, b) => text.indexOf(a) - text.indexOf(b));
}

/** True when the text contains Tamil script. */
export const hasTamilScript = (text: string) => TAMIL_CHAR.test(text);

/* ------------------------------------------------------------------ */
/* Categories                                                          */
/* ------------------------------------------------------------------ */

const TAMIL_CATEGORY_RULES: [string, RegExp, string[]][] = [
  ["Finance", /\b(eb|kattu|kattanum|katta|kattidu|panam|vari|vaadagai|vadagai|emi|current\s+bill)\b/i, ["கட்டு", "கட்டணம்", "பணம்", "வரி", "வாடகை", "பில்"]],
  ["Shopping", /\b(vaangu|vangu|vaanganum|vanganum|vaangi|vaangidu|vangidu)\b/i, ["வாங்கு", "வாங்கணும்", "வாங்க"]],
  ["Health", /\b(maathirai|mathirai|marunthu|marundhu|doctor|hospital|nadai|udarpayirchi)\b/i, ["மாத்திரை", "மருந்து", "மருத்துவர்", "நடை"]],
  ["Personal", /\b(amma|appa|thatha|paati|paatti|veedu|veetu|kudumbam)\b/i, ["அம்மா", "அப்பா", "வீடு", "குடும்பம்"]],
];

/** Category for Tamil / Tanglish wording, or null. */
export function tamilCategory(text: string): string | null {
  for (const [name, re, words] of TAMIL_CATEGORY_RULES) {
    if (re.test(text) || words.some((w) => text.includes(w))) return name;
  }
  return null;
}
