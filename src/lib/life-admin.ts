// Life-admin templates: ready-made recurring tasks for Indian households
// (EB bill, property tax, LIC premium, vehicle insurance…). Each has a sensible
// default repeat, a lead-time reminder and, where it helps, a vault entry for
// the reference number (policy / consumer number). Pure: used by the gallery
// (client) and by POST /api/tasks/templates (server).

import { addDaysKey, zonedToUtc } from "./time";
import type { VaultCategory } from "@/components/vault/guard";

export type TemplateRepeat = "NONE" | "MONTHLY" | "YEARLY";

/** How the first due date is suggested. The person can always change it. */
export type DueRule =
  | { kind: "dayOfMonth"; day: number } // next 5th, next 15th…
  | { kind: "fixed"; dates: string[] } // "MM-dd" anniversaries, e.g. ["07-31"] or ["03-31", "09-30"]
  | { kind: "inDays"; days: number }; // a few weeks out, for things with personal dates

export interface LifeAdminTemplate {
  key: string;
  name: string;
  /** Tamil name shown under the English one. */
  tamil: string;
  /** lucide-react icon name (mapped in the gallery). */
  icon: "Zap" | "Droplets" | "Landmark" | "ShieldCheck" | "Car" | "FileCheck2" | "Wind" | "Flame" | "GraduationCap" | "Home" | "CreditCard" | "Smartphone" | "ReceiptIndianRupee" | "PiggyBank";
  title: string;
  category: string;
  repeat: TemplateRepeat;
  /** For MONTHLY: every N months (EB is billed every 2 months in Tamil Nadu). */
  everyMonths?: number;
  /** Other sensible choices for the repeat picker. */
  repeatChoices?: { repeat: TemplateRepeat; everyMonths?: number }[];
  /** Reminder this many days before the due date, at 09:00. */
  leadDays: number;
  due: DueRule;
  /** Typical amount hint for the amount field (major units, INR). */
  amountHint?: string;
  hint: string;
  /**
   * Reference details worth keeping in the vault. Never passwords, PINs or
   * card numbers — the vault refuses those (src/components/vault/guard.ts).
   */
  vault?: { category: VaultCategory; title: string; fields: { label: string; sensitive?: boolean; placeholder?: string }[] };
  /** Shown instead of the vault option when the reference must stay out of the app. */
  vaultNote?: string;
}

const MONTHLY_CHOICES = [{ repeat: "MONTHLY" as const }, { repeat: "MONTHLY" as const, everyMonths: 2 }, { repeat: "MONTHLY" as const, everyMonths: 3 }];
const PREMIUM_CHOICES = [
  { repeat: "MONTHLY" as const },
  { repeat: "MONTHLY" as const, everyMonths: 3 },
  { repeat: "MONTHLY" as const, everyMonths: 6 },
  { repeat: "YEARLY" as const },
];

export const LIFE_ADMIN_TEMPLATES: LifeAdminTemplate[] = [
  {
    key: "eb-bill",
    name: "EB bill",
    tamil: "மின் கட்டணம்",
    icon: "Zap",
    title: "Pay EB bill",
    category: "Finance",
    repeat: "MONTHLY",
    everyMonths: 2,
    repeatChoices: MONTHLY_CHOICES,
    leadDays: 3,
    due: { kind: "dayOfMonth", day: 15 },
    amountHint: "1,200",
    hint: "Electricity is billed every 2 months in Tamil Nadu; pick monthly if your board bills monthly.",
    vault: { category: "Custom", title: "EB connection", fields: [{ label: "Consumer number", placeholder: "e.g. 04-123-456" }, { label: "Electricity board", placeholder: "TNPDCL" }] },
  },
  {
    key: "water-tax",
    name: "Water tax",
    tamil: "குடிநீர் வரி",
    icon: "Droplets",
    title: "Pay water tax",
    category: "Finance",
    repeat: "MONTHLY",
    everyMonths: 6,
    repeatChoices: [{ repeat: "MONTHLY", everyMonths: 6 }, { repeat: "YEARLY" }, { repeat: "MONTHLY", everyMonths: 3 }],
    leadDays: 7,
    due: { kind: "fixed", dates: ["03-31", "09-30"] },
    amountHint: "900",
    hint: "Water and sewerage tax is usually due every half year.",
    vault: { category: "Custom", title: "Water connection", fields: [{ label: "Connection / CMWSSB number" }, { label: "Area / ward" }] },
  },
  {
    key: "property-tax",
    name: "Property tax",
    tamil: "சொத்து வரி",
    icon: "Landmark",
    title: "Pay property tax",
    category: "Finance",
    repeat: "MONTHLY",
    everyMonths: 6,
    repeatChoices: [{ repeat: "MONTHLY", everyMonths: 6 }, { repeat: "YEARLY" }],
    leadDays: 14,
    due: { kind: "fixed", dates: ["03-31", "09-30"] },
    amountHint: "4,500",
    hint: "Corporations collect property tax every half year (by 30 Sep and 31 Mar); paying early often earns a rebate.",
    vault: { category: "Custom", title: "Property tax assessment", fields: [{ label: "Assessment number" }, { label: "Zone / ward" }] },
  },
  {
    key: "lic-premium",
    name: "LIC premium",
    tamil: "எல்ஐசி பிரீமியம்",
    icon: "ShieldCheck",
    title: "Pay LIC premium",
    category: "Finance",
    repeat: "YEARLY",
    repeatChoices: PREMIUM_CHOICES,
    leadDays: 15,
    due: { kind: "inDays", days: 30 },
    amountHint: "12,000",
    hint: "Set the date from your premium notice. LIC allows a grace period, but the reminder comes two weeks early.",
    vault: { category: "Insurance", title: "LIC policy", fields: [{ label: "Provider", placeholder: "LIC" }, { label: "Policy number", sensitive: true }, { label: "Renewal date" }, { label: "Helpline", placeholder: "022 6827 6827" }] },
  },
  {
    key: "vehicle-insurance",
    name: "Vehicle insurance",
    tamil: "வாகன காப்பீடு",
    icon: "Car",
    title: "Renew vehicle insurance",
    category: "Vehicle",
    repeat: "YEARLY",
    leadDays: 15,
    due: { kind: "inDays", days: 30 },
    amountHint: "8,000",
    hint: "Use the expiry date on your policy. Riding without valid insurance is an offence.",
    vault: { category: "Insurance", title: "Vehicle insurance", fields: [{ label: "Provider" }, { label: "Policy number", sensitive: true }, { label: "Vehicle registration", placeholder: "TN 01 AB 1234" }, { label: "Renewal date" }] },
  },
  {
    key: "vehicle-fc",
    name: "Vehicle FC / permit",
    tamil: "எஃப்சி / பெர்மிட்",
    icon: "FileCheck2",
    title: "Renew vehicle FC / permit",
    category: "Vehicle",
    repeat: "YEARLY",
    repeatChoices: [{ repeat: "YEARLY" }, { repeat: "MONTHLY", everyMonths: 24 }],
    leadDays: 30,
    due: { kind: "inDays", days: 45 },
    hint: "Fitness certificate and permit renewals for commercial vehicles; the RTO needs time, so the reminder is a month early.",
    vault: { category: "Vehicle", title: "Vehicle", fields: [{ label: "Registration", placeholder: "TN 01 AB 1234" }, { label: "Make / Model" }, { label: "FC valid till" }, { label: "Permit valid till" }] },
  },
  {
    key: "puc",
    name: "Pollution check (PUC)",
    tamil: "புகை சான்றிதழ்",
    icon: "Wind",
    title: "Renew PUC certificate",
    category: "Vehicle",
    repeat: "MONTHLY",
    everyMonths: 6,
    repeatChoices: [{ repeat: "MONTHLY", everyMonths: 6 }, { repeat: "YEARLY" }],
    leadDays: 7,
    due: { kind: "inDays", days: 30 },
    amountHint: "100",
    hint: "PUC is valid for 6 months on most vehicles (a year for new BS-VI ones).",
    vault: { category: "Vehicle", title: "Vehicle", fields: [{ label: "Registration", placeholder: "TN 01 AB 1234" }, { label: "PUC valid till" }] },
  },
  {
    key: "gas-cylinder",
    name: "Gas cylinder booking",
    tamil: "சிலிண்டர் புக்கிங்",
    icon: "Flame",
    title: "Book gas cylinder",
    category: "Home",
    repeat: "MONTHLY",
    everyMonths: 2,
    repeatChoices: MONTHLY_CHOICES,
    leadDays: 0,
    due: { kind: "inDays", days: 45 },
    amountHint: "850",
    hint: "A 14.2 kg cylinder lasts most families about two months. Book a few days before it runs out.",
    vault: { category: "Custom", title: "LPG connection", fields: [{ label: "LPG consumer number" }, { label: "Distributor" }, { label: "Booking number", placeholder: "IVRS / WhatsApp number" }] },
  },
  {
    key: "school-fees",
    name: "School / college fees",
    tamil: "பள்ளி / கல்லூரி கட்டணம்",
    icon: "GraduationCap",
    title: "Pay school fees",
    category: "Finance",
    repeat: "MONTHLY",
    everyMonths: 3,
    repeatChoices: [{ repeat: "MONTHLY" }, { repeat: "MONTHLY", everyMonths: 3 }, { repeat: "MONTHLY", everyMonths: 6 }, { repeat: "YEARLY" }],
    leadDays: 7,
    due: { kind: "dayOfMonth", day: 10 },
    amountHint: "25,000",
    hint: "Term fees are usually quarterly; change it to match the school's schedule.",
    vault: { category: "Family", title: "School admission", fields: [{ label: "Student name" }, { label: "Admission / roll number" }, { label: "School office phone" }] },
  },
  {
    key: "house-rent",
    name: "House rent",
    tamil: "வீட்டு வாடகை",
    icon: "Home",
    title: "Pay house rent",
    category: "Finance",
    repeat: "MONTHLY",
    leadDays: 2,
    due: { kind: "dayOfMonth", day: 5 },
    amountHint: "15,000",
    hint: "Rent is usually due in the first week of the month.",
    vault: { category: "Address", title: "Rented house", fields: [{ label: "Owner name" }, { label: "Owner phone" }, { label: "Agreement renewal" }] },
  },
  {
    key: "credit-card",
    name: "Credit card bill",
    tamil: "கிரெடிட் கார்டு பில்",
    icon: "CreditCard",
    title: "Pay credit card bill",
    category: "Finance",
    repeat: "MONTHLY",
    leadDays: 3,
    due: { kind: "dayOfMonth", day: 20 },
    amountHint: "10,000",
    hint: "Pay the full amount before the due date to avoid interest.",
    vaultNote: "Card numbers aren't stored in MyDiary. Keep them in your bank's app or a password manager.",
  },
  {
    key: "recharge",
    name: "Mobile / DTH recharge",
    tamil: "மொபைல் / டிடிஎச் ரீசார்ஜ்",
    icon: "Smartphone",
    title: "Recharge mobile / DTH",
    category: "Finance",
    repeat: "MONTHLY",
    repeatChoices: [{ repeat: "MONTHLY" }, { repeat: "MONTHLY", everyMonths: 3 }, { repeat: "YEARLY" }],
    leadDays: 2,
    due: { kind: "inDays", days: 28 },
    amountHint: "299",
    hint: "Plans of 28 days drift each month; adjust the date after each recharge.",
    vault: { category: "Subscription", title: "Mobile / DTH plan", fields: [{ label: "Mobile number" }, { label: "DTH subscriber ID" }, { label: "Plan" }] },
  },
  {
    key: "income-tax",
    name: "Income tax filing",
    tamil: "வருமான வரி தாக்கல்",
    icon: "ReceiptIndianRupee",
    title: "File income tax return",
    category: "Finance",
    repeat: "YEARLY",
    leadDays: 30,
    due: { kind: "fixed", dates: ["07-31"] },
    hint: "The ITR deadline for most individuals is 31 July. Collect Form 16 and the AIS early.",
    vaultNote: "Link an existing vault entry if you like; this template doesn't ask for your PAN.",
  },
  {
    key: "fd-maturity",
    name: "FD maturity",
    tamil: "வைப்பு நிதி முதிர்வு",
    icon: "PiggyBank",
    title: "FD matures: renew or withdraw",
    category: "Finance",
    repeat: "NONE",
    repeatChoices: [{ repeat: "NONE" }, { repeat: "YEARLY" }],
    leadDays: 7,
    due: { kind: "inDays", days: 90 },
    amountHint: "1,00,000",
    hint: "Decide a week before maturity whether to renew, so it doesn't auto-renew at a lower rate.",
    vault: { category: "Document", title: "Fixed deposit", fields: [{ label: "Bank / branch" }, { label: "FD receipt number", sensitive: true }, { label: "Maturity date" }] },
  },
];

export const templateByKey = (key: string) => LIFE_ADMIN_TEMPLATES.find((t) => t.key === key);

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-based
const pad = (n: number) => String(n).padStart(2, "0");

/** The suggested first due date (yyyy-MM-dd), strictly after today. */
export function suggestDueDate(rule: DueRule, today: string): string {
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  switch (rule.kind) {
    case "inDays":
      return addDaysKey(today, rule.days);
    case "dayOfMonth": {
      let year = y;
      let month = m;
      if (d >= Math.min(rule.day, daysInMonth(y, m))) {
        month += 1;
        if (month > 12) {
          month = 1;
          year += 1;
        }
      }
      return `${year}-${pad(month)}-${pad(Math.min(rule.day, daysInMonth(year, month)))}`;
    }
    case "fixed": {
      const candidates = [y, y + 1].flatMap((yr) => rule.dates.map((md) => `${yr}-${md}`)).sort();
      return candidates.find((c) => c > today) ?? candidates[candidates.length - 1]!;
    }
  }
}

/**
 * When the lead-time reminder fires: `leadDays` before the due date at 09:00
 * in the user's timezone. Null when that moment has already passed (the
 * due-date and overdue alerts still apply).
 */
export function leadReminderAt(due: string, leadDays: number, tz: string, now: Date = new Date()): Date | null {
  const at = zonedToUtc(addDaysKey(due, -Math.max(0, leadDays)), "09:00", tz);
  return at.getTime() > now.getTime() ? at : null;
}

export function describeRepeat(repeat: TemplateRepeat, everyMonths?: number | null): string {
  if (repeat === "NONE") return "Once";
  if (repeat === "YEARLY") return "Every year";
  const n = everyMonths ?? 1;
  if (n <= 1) return "Every month";
  if (n === 12) return "Every year";
  return `Every ${n} months`;
}

export function describeLead(days: number): string {
  if (days <= 0) return "Reminder on the day";
  if (days === 1) return "Reminder 1 day before";
  if (days % 7 === 0 && days <= 28) return `Reminder ${days / 7} week${days === 7 ? "" : "s"} before`;
  return `Reminder ${days} days before`;
}
