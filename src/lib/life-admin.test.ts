import { describe, expect, it } from "vitest";
import { LIFE_ADMIN_TEMPLATES, describeLead, describeRepeat, leadReminderAt, suggestDueDate, templateByKey } from "./life-admin";
import { vaultProblem, VAULT_CATEGORIES } from "@/components/vault/guard";
import { monthsFromRule, monthsRule, nextOccurrence, describeRecurrence } from "./recurrence";

describe("life-admin templates", () => {
  it("covers the household list with unique keys", () => {
    const keys = LIFE_ADMIN_TEMPLATES.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of ["eb-bill", "water-tax", "property-tax", "lic-premium", "vehicle-insurance", "vehicle-fc", "puc", "gas-cylinder", "school-fees", "house-rent", "credit-card", "recharge", "income-tax", "fd-maturity"]) {
      expect(templateByKey(k), k).toBeDefined();
    }
  });

  it("every template has a sensible repeat and lead time", () => {
    for (const t of LIFE_ADMIN_TEMPLATES) {
      expect(t.leadDays).toBeGreaterThanOrEqual(0);
      expect(t.leadDays).toBeLessThanOrEqual(60);
      if (t.repeat === "MONTHLY") expect(t.everyMonths ?? 1).toBeGreaterThanOrEqual(1);
      const choices = t.repeatChoices ?? [{ repeat: t.repeat, everyMonths: t.everyMonths }];
      expect(choices.some((c) => c.repeat === t.repeat && (c.everyMonths ?? 1) === (t.everyMonths ?? 1)), `${t.key} default is a choice`).toBe(true);
    }
    expect(templateByKey("eb-bill")!.everyMonths).toBe(2);
    expect(templateByKey("income-tax")!.due).toEqual({ kind: "fixed", dates: ["07-31"] });
    expect(templateByKey("fd-maturity")!.repeat).toBe("NONE");
  });

  it("vault suggestions pass the vault's own rules, and card numbers never get one", () => {
    for (const t of LIFE_ADMIN_TEMPLATES) {
      if (!t.vault) continue;
      expect(VAULT_CATEGORIES).toContain(t.vault.category);
      const fields = t.vault.fields.map((f) => ({ label: f.label, value: "", sensitive: !!f.sensitive }));
      expect(vaultProblem(t.vault.title, fields), t.key).toBeNull();
    }
    expect(templateByKey("credit-card")!.vault).toBeUndefined();
    expect(templateByKey("credit-card")!.vaultNote).toMatch(/card numbers/i);
  });

  it("the vault still refuses a card number typed into a template field", () => {
    const fields = [{ label: "Consumer number", value: "4111 1111 1111 1111", sensitive: false }];
    expect(vaultProblem("EB connection", fields)).toMatch(/card number/);
  });
});

describe("suggestDueDate", () => {
  it("day of month: next occurrence after today", () => {
    expect(suggestDueDate({ kind: "dayOfMonth", day: 5 }, "2026-11-17")).toBe("2026-12-05");
    expect(suggestDueDate({ kind: "dayOfMonth", day: 20 }, "2026-11-17")).toBe("2026-11-20");
    expect(suggestDueDate({ kind: "dayOfMonth", day: 17 }, "2026-11-17")).toBe("2026-12-17");
    expect(suggestDueDate({ kind: "dayOfMonth", day: 5 }, "2026-12-10")).toBe("2027-01-05");
    expect(suggestDueDate({ kind: "dayOfMonth", day: 31 }, "2027-02-10")).toBe("2027-02-28");
  });
  it("fixed dates: income tax on 31 July, property tax half-yearly", () => {
    expect(suggestDueDate({ kind: "fixed", dates: ["07-31"] }, "2026-11-17")).toBe("2027-07-31");
    expect(suggestDueDate({ kind: "fixed", dates: ["07-31"] }, "2026-05-01")).toBe("2026-07-31");
    expect(suggestDueDate({ kind: "fixed", dates: ["03-31", "09-30"] }, "2026-11-17")).toBe("2027-03-31");
    expect(suggestDueDate({ kind: "fixed", dates: ["03-31", "09-30"] }, "2026-06-01")).toBe("2026-09-30");
  });
  it("in N days", () => {
    expect(suggestDueDate({ kind: "inDays", days: 30 }, "2026-11-17")).toBe("2026-12-17");
  });
});

describe("leadReminderAt", () => {
  const now = new Date("2026-11-17T04:30:00Z"); // 10:00 IST
  it("N days before at 09:00 in the user's timezone", () => {
    expect(leadReminderAt("2026-12-05", 3, "Asia/Kolkata", now)!.toISOString()).toBe("2026-12-02T03:30:00.000Z");
    expect(leadReminderAt("2026-12-05", 0, "Asia/Kolkata", now)!.toISOString()).toBe("2026-12-05T03:30:00.000Z");
  });
  it("null when that moment has passed", () => {
    expect(leadReminderAt("2026-11-18", 3, "Asia/Kolkata", now)).toBeNull();
    expect(leadReminderAt("2026-11-17", 0, "Asia/Kolkata", now)).toBeNull(); // 09:00 today already gone
  });
});

describe("labels", () => {
  it("describes repeats and lead times", () => {
    expect(describeRepeat("MONTHLY", 2)).toBe("Every 2 months");
    expect(describeRepeat("MONTHLY")).toBe("Every month");
    expect(describeRepeat("YEARLY")).toBe("Every year");
    expect(describeRepeat("NONE")).toBe("Once");
    expect(describeLead(0)).toBe("Reminder on the day");
    expect(describeLead(14)).toBe("Reminder 2 weeks before");
    expect(describeLead(15)).toBe("Reminder 15 days before");
  });
});

describe("every N months (Task.recurrenceRule)", () => {
  it("round-trips the rule text", () => {
    expect(monthsRule(2)).toBe("every 2 months");
    expect(monthsRule(1)).toBeNull();
    expect(monthsFromRule("every 6 months")).toBe(6);
    expect(monthsFromRule(null)).toBe(1);
    expect(monthsFromRule("every 2 days")).toBe(1);
    expect(monthsFromRule("every 99 months")).toBe(1);
  });
  it("steps N months in nextOccurrence", () => {
    const from = new Date("2026-12-15T18:29:00Z");
    expect(nextOccurrence(from, { recurrence: "MONTHLY", intervalMonths: 2 }, from)!.toISOString()).toBe("2027-02-15T18:29:00.000Z");
    expect(nextOccurrence(from, { recurrence: "MONTHLY" }, from)!.toISOString()).toBe("2027-01-15T18:29:00.000Z");
    expect(describeRecurrence({ recurrence: "MONTHLY", intervalMonths: 6 })).toBe("Every 6 months");
  });
});
