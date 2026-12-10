import { describe, expect, it } from "vitest";
import { parseCapture } from "./parse";
import { applyTimeOfDay, foldTanglish, normalizeTamil, tamilCategory } from "./tamil";

// Tuesday 17 Nov 2026, 10:00 in Asia/Kolkata (04:30 UTC) — same reference as parse.test.ts.
const NOW = new Date("2026-11-17T04:30:00Z");
const TZ = "Asia/Kolkata";
const parse = (t: string) => parseCapture(t, NOW, TZ);
const TODAY = "2026-11-17";
const TOMORROW = "2026-11-18";
const YESTERDAY = "2026-11-16";

describe("Tamil quick add — spec examples", () => {
  it("naalai kaalai 9 mani EB bill kattu → tomorrow 09:00", () => {
    const p = parse("naalai kaalai 9 mani EB bill kattu");
    expect(p.intent).toBe("task");
    expect(p.title).toBe("EB bill kattu");
    expect(p.date).toBe(TOMORROW);
    expect(p.time).toBe("09:00");
    expect(p.category).toBe("Finance");
    expect(p.confidence).toBe("high");
    expect(p.tamil).toBe(true);
    expect(p.matched).toEqual(["naalai kaalai 9 mani"]);
  });

  it("இன்று மாலை 6 மணிக்கு பால் வாங்கு → today 18:00", () => {
    const p = parse("இன்று மாலை 6 மணிக்கு பால் வாங்கு");
    expect(p.title).toBe("பால் வாங்கு");
    expect(p.date).toBe(TODAY);
    expect(p.time).toBe("18:00");
    expect(p.category).toBe("Shopping");
    expect(p.matched).toEqual(["இன்று மாலை 6 மணிக்கு"]);
  });
});

describe("day words and spelling variants", () => {
  it.each([
    ["nalaiku", TOMORROW],
    ["naalaikku", TOMORROW],
    ["naalaiku", TOMORROW],
    ["Naalai", TOMORROW],
    ["nalai", TOMORROW],
    ["நாளை", TOMORROW],
    ["நாளைக்கு", TOMORROW],
    ["inniki", TODAY],
    ["inniku", TODAY],
    ["innaikku", TODAY],
    ["indru", TODAY],
    ["இன்னைக்கு", TODAY],
    ["nethu", YESTERDAY],
    ["neththu", YESTERDAY],
    ["netru", YESTERDAY],
    ["நேற்று", YESTERDAY],
    ["naalai marunaal", "2026-11-19"],
    ["naalanniki", "2026-11-19"],
    ["நாளை மறுநாள்", "2026-11-19"],
  ])("%s pay rent → %s", (word, date) => {
    const p = parse(`${word} pay rent`);
    expect(p.date).toBe(date);
    expect(p.title).toBe("Pay rent");
  });

  it("day word anywhere in the sentence", () => {
    const p = parse("EB bill kattu naalaikku");
    expect(p.date).toBe(TOMORROW);
    expect(p.title).toBe("EB bill kattu");
  });

  it("folds romanisation variants onto one key", () => {
    expect(foldTanglish("naalaikku")).toBe(foldTanglish("nalaiku"));
    expect(foldTanglish("aduththa")).toBe(foldTanglish("adutha"));
    expect(foldTanglish("Saayankaalam")).toBe(foldTanglish("sayankalam"));
    expect(foldTanglish("madhiyam")).not.toBe(foldTanglish("mathiyam")); // dh→d, th→t: both listed in the dictionary
  });
});

describe("times: mani, time of day", () => {
  it.each([
    ["naalai kaalai 9 mani", TOMORROW, "09:00"],
    ["naalai kalai 7 mani", TOMORROW, "07:00"],
    ["naalai kaalaila 7 mani", TOMORROW, "07:00"],
    ["naalai madhiyam 2 mani", TOMORROW, "14:00"],
    ["naalai mathiyam 12 mani", TOMORROW, "12:00"],
    ["naalai madhiyam 11 mani", TOMORROW, "11:00"],
    ["inniki saayankaalam 5 mani", TODAY, "17:00"],
    ["inniki sayangalam 5.30 mani", TODAY, "17:30"],
    ["inniki maalai 6 mani", TODAY, "18:00"],
    ["inniki iravu 9 mani", TODAY, "21:00"],
    ["inniki raathiri 10 mani", TODAY, "22:00"],
    ["inniki rathiri 12 mani", TODAY, "23:59"],
    ["naalai 9 mani", TOMORROW, "09:00"],
    ["naalai 18 mani", TOMORROW, "18:00"],
    ["naalai 9:45 mani", TOMORROW, "09:45"],
    ["naalai 9 arai mani", TOMORROW, "09:30"],
    ["naalai 9 mani arai", TOMORROW, "09:30"],
    ["naalai 8 mani 15 nimisham", TOMORROW, "08:15"],
    ["naalai 9 manikku", TOMORROW, "09:00"],
    ["naalai 9 mani ku", TOMORROW, "09:00"],
    ["naalai 9mani", TOMORROW, "09:00"],
    ["naalai onbadhu mani", TOMORROW, "09:00"],
    ["naalai maalai aaru mani", TOMORROW, "18:00"],
    ["naalai maalai 6", TOMORROW, "18:00"],
    ["நாளை காலை 9 மணிக்கு", TOMORROW, "09:00"],
    ["நாளை மதியம் 1 மணிக்கு", TOMORROW, "13:00"],
    ["இன்று இரவு 9 மணிக்கு", TODAY, "21:00"],
    ["இன்று ராத்திரி 8 மணிக்கு", TODAY, "20:00"],
    ["இன்று சாயங்காலம் 4 மணிக்கு", TODAY, "16:00"],
    ["இன்று 6மணிக்கு", TODAY, "18:00".replace("18", "06")],
    ["இன்று ௬ மணிக்கு", TODAY, "06:00"],
  ])("%s → %s %s", (phrase, date, time) => {
    const p = parse(`${phrase} doctor visit`);
    expect(p.date).toBe(date);
    expect(p.time).toBe(time);
    expect(p.title).toBe("Doctor visit");
  });

  it("time of day alone uses the same defaults as English", () => {
    expect(parse("naalai kaalai gym").time).toBe("09:00");
    expect(parse("naalai madhiyam lunch").time).toBe("12:00");
    expect(parse("naalai saayankaalam walk").time).toBe("18:00");
    expect(parse("naalai iravu call amma").time).toBe("20:00");
  });

  it("strong time-of-day words work without a day word (next occurrence of that time)", () => {
    const p = parse("saayankaalam 5 mani gym");
    expect(p.time).toBe("17:00");
    expect(p.date).not.toBeNull();
  });

  it("applyTimeOfDay maps 12-hour readings", () => {
    expect(applyTimeOfDay(9, "morning")).toBe(9);
    expect(applyTimeOfDay(3, "noon")).toBe(15);
    expect(applyTimeOfDay(6, "evening")).toBe(18);
    expect(applyTimeOfDay(10, "night")).toBe(22);
    expect(applyTimeOfDay(2, "night")).toBe(2);
    expect(applyTimeOfDay(12, "night")).toBe(24);
    expect(applyTimeOfDay(15, "morning")).toBe(15);
    expect(applyTimeOfDay(7, null)).toBe(7);
  });
});

describe("weeks, months, weekdays", () => {
  it.each([
    ["aduththa vaaram", "2026-11-24"],
    ["adutha vaaram", "2026-11-24"],
    ["aduththa varam", "2026-11-24"],
    ["அடுத்த வாரம்", "2026-11-24"],
    ["aduththa maasam", "2026-12-17"],
    ["adutha masam", "2026-12-17"],
    ["அடுத்த மாதம்", "2026-12-17"],
    ["indha maasam", "2026-11-30"],
    ["intha vaaram", "2026-11-22"],
    ["3 naal kalichu", "2026-11-20"],
    ["2 vaaram kazhithu", "2026-12-01"],
  ])("%s LIC premium → %s", (phrase, date) => {
    const p = parse(`${phrase} LIC premium`);
    expect(p.date).toBe(date);
    expect(p.title).toBe("LIC premium");
  });

  it.each([
    // Tuesday 17 Nov → upcoming weekday
    ["velli kizhamai", "2026-11-20"],
    ["vellikizhamai", "2026-11-20"],
    ["sani kilamai", "2026-11-21"],
    ["nyayiru kizhamai", "2026-11-22"],
    ["gnayiru kizhamai", "2026-11-22"],
    ["thingal kizhamai", "2026-11-23"],
    ["thingatkizhamai", "2026-11-23"],
    ["budhan kizhamai", "2026-11-18"],
    ["puthan kizhamai", "2026-11-18"],
    ["vyazhan kizhamai", "2026-11-19"],
    ["viyazhan kizhamai", "2026-11-19"],
    ["வெள்ளிக்கிழமை", "2026-11-20"],
    ["சனிக்கிழமை", "2026-11-21"],
    ["புதன் கிழமை", "2026-11-18"],
    ["velli anru", "2026-11-20"],
    ["indha sani", "2026-11-21"],
    ["aduththa velli", "2026-11-27"],
    ["அடுத்த திங்கள்", "2026-11-23"],
  ])("%s → %s", (phrase, date) => {
    const p = parse(`${phrase} rent kattu`);
    expect(p.date).toBe(date);
    expect(p.title).toBe("Rent kattu");
  });

  it("weekday with a time", () => {
    const p = parse("velli kizhamai maalai 7 mani movie");
    expect(p.date).toBe("2026-11-20");
    expect(p.time).toBe("19:00");
    expect(p.title).toBe("Movie");
  });

  it("day of the month: N thethi", () => {
    expect(parse("25 thethi rent").date).toBe("2026-11-25");
    expect(parse("5 thethi rent").date).toBe("2026-12-05"); // already past this month
    expect(parse("15-am thethi rent").date).toBe("2026-12-15");
    expect(parse("aduththa maasam 20 thethi school fees").date).toBe("2026-12-20");
    expect(parse("31 thethi").date).toBe("2026-11-30"); // clamped to the month's length
    const p = parse("maasam 25 thethi rent");
    expect(p.title).toBe("Rent");
  });
});

describe("repeats", () => {
  it("ovvoru maasam → monthly", () => {
    const p = parse("ovvoru maasam 5 thethi EB bill kattu");
    expect(p.recurrence.kind).toBe("MONTHLY");
    expect(p.date).toBe("2026-12-05");
    expect(p.title).toBe("EB bill kattu");
  });

  it("maasa maasam → monthly", () => {
    expect(parse("maasa maasam rent kattu").recurrence.kind).toBe("MONTHLY");
  });

  it("dhinamum / ovvoru naalum → daily", () => {
    expect(parse("dhinamum kaalai 6 mani walk").recurrence.kind).toBe("DAILY");
    expect(parse("dhinamum kaalai 6 mani walk").time).toBe("06:00");
    expect(parse("ovvoru naalum thanni kudi").recurrence.kind).toBe("DAILY");
    expect(parse("தினமும் யோகா").recurrence.kind).toBe("DAILY");
  });

  it("ovvoru vaaram / weekday / varusham", () => {
    expect(parse("ovvoru vaaram veedu clean").recurrence.kind).toBe("WEEKLY");
    expect(parse("ovvoru velli kizhamai kovil").recurrence).toEqual({ kind: "WEEKLY", daysOfWeek: [5] });
    expect(parse("ovvoru varusham car insurance").recurrence.kind).toBe("YEARLY");
  });

  it("ovvoru 2 mani neram → every 2 hours reminder", () => {
    const p = parse("ovvoru 2 mani neram thanni kudi");
    expect(p.intent).toBe("reminder");
    expect(p.recurrence).toEqual({ kind: "HOURLY", intervalMinutes: 120 });
    expect(p.title).toBe("Thanni kudi");
  });
});

describe("no false positives", () => {
  it("English input is untouched", () => {
    const n = normalizeTamil("Call John tomorrow at 10 AM", NOW, TZ);
    expect(n.tamil).toBe(false);
    expect(n.text).toBe("Call John tomorrow at 10 AM");
    expect(parse("Call John tomorrow at 10 AM").tamil).toBeUndefined();
  });

  it("mani as a name is not a time", () => {
    const p = parse("Call Mani tomorrow at 10 AM");
    expect(p.title).toBe("Call Mani");
    expect(p.time).toBe("10:00");
  });

  it("weekday words that are also nouns need context (velli = silver)", () => {
    const p = parse("buy velli kolusu");
    expect(p.date).toBeNull();
    expect(p.title).toBe("Buy velli kolusu");
  });

  it("weak time-of-day words need context (malai = hill, kaalai = bull)", () => {
    expect(parse("malai trek planning").time).toBeNull();
    expect(parse("kaalai maadu photo").time).toBeNull();
  });

  it("mixed English and Tanglish", () => {
    const p = parse("tomorrow kaalai 9 mani dentist");
    expect(p.date).toBe(TOMORROW);
    expect(p.time).toBe("09:00");
    expect(p.title).toBe("Dentist");
    const q = parse("naalai 9am EB bill");
    expect(q.date).toBe(TOMORROW);
    expect(q.time).toBe("09:00");
    expect(q.matched).toEqual(["naalai", "9am"]);
  });

  it("quantities glued to units stay in the title", () => {
    expect(parse("naalai 2kg arisi vaangu").title).toBe("2kg arisi vaangu");
  });
});

describe("tamilCategory", () => {
  it("recognises Tamil and Tanglish wording", () => {
    expect(tamilCategory("EB bill kattu")).toBe("Finance");
    expect(tamilCategory("வாடகை கட்டு")).toBe("Finance");
    expect(tamilCategory("paal vaangu")).toBe("Shopping");
    expect(tamilCategory("மாத்திரை")).toBe("Health");
    expect(tamilCategory("hello")).toBeNull();
  });
});
