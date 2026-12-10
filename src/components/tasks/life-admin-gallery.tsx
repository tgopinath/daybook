"use client";
import { useMemo, useState } from "react";
import {
  ArrowLeft, Car, Check, CreditCard, Droplets, FileCheck2, Flame, GraduationCap, Home, KeyRound, Landmark, PiggyBank, ReceiptIndianRupee, ShieldCheck, Smartphone, Wind, Zap,
  type LucideIcon,
} from "lucide-react";
import { create } from "@/components/ui/store";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { toast, toastError } from "@/components/ui/toast";
import { api, refresh, SUMMARY_KEYS, useApi } from "@/lib/client";
import { useMe, useTz } from "@/lib/use-me";
import { dayKey } from "@/lib/time";
import { currencySymbol, parseAmount } from "@/lib/money";
import { cn } from "@/lib/utils";
import { LIFE_ADMIN_TEMPLATES, describeLead, describeRepeat, leadReminderAt, suggestDueDate, type LifeAdminTemplate, type TemplateRepeat } from "@/lib/life-admin";
import { fieldProblem } from "@/components/vault/guard";
import { openTaskDialog } from "./task-dialog";
import type { WireTask } from "./types";

const ICONS: Record<LifeAdminTemplate["icon"], LucideIcon> = {
  Zap, Droplets, Landmark, ShieldCheck, Car, FileCheck2, Wind, Flame, GraduationCap, Home, CreditCard, Smartphone, ReceiptIndianRupee, PiggyBank,
};

const store = create<{ open: boolean; key: string | null; nonce: number }>({ open: false, key: null, nonce: 0 });

/** Opens the life-admin template gallery (optionally straight at one template). */
export function openLifeAdmin(key?: string) {
  store.set((s) => ({ open: true, key: key ?? null, nonce: s.nonce + 1 }));
}

export function LifeAdminHost() {
  const s = store.use();
  if (!s.nonce) return null;
  return <Gallery key={s.nonce} open={s.open} initialKey={s.key} />;
}

function Gallery({ open, initialKey }: { open: boolean; initialKey: string | null }) {
  const [key, setKey] = useState<string | null>(initialKey);
  const tpl = LIFE_ADMIN_TEMPLATES.find((t) => t.key === key) ?? null;
  const close = () => store.set({ open: false });
  // Which templates already have an open task, so the gallery can say "Added".
  const { data } = useApi<{ items: WireTask[] }>(open ? "/api/tasks?view=active&counts=0&limit=1000" : null);
  const added = useMemo(() => new Set((data?.items ?? []).map((t) => t.templateKey).filter(Boolean) as string[]), [data]);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && close()}
      title={tpl ? tpl.name : "Bills & renewals"}
      description={tpl ? tpl.tamil : "Ready-made reminders for household paperwork. Tap one to add it."}
      size="lg"
    >
      {tpl ? <TemplateForm tpl={tpl} onBack={() => setKey(null)} onDone={close} /> : <Grid added={added} onPick={setKey} />}
    </Dialog>
  );
}

function Grid({ added, onPick }: { added: Set<string>; onPick: (key: string) => void }) {
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Templates">
      {LIFE_ADMIN_TEMPLATES.map((t) => {
        const Icon = ICONS[t.icon];
        const has = added.has(t.key);
        return (
          <li key={t.key}>
            <button
              type="button"
              onClick={() => onPick(t.key)}
              className="flex h-full min-h-[104px] w-full flex-col items-start gap-2 rounded-[14px] border border-line p-3 text-left transition-colors hover:border-line-strong hover:bg-surface-2/60 active:scale-[0.99]"
            >
              <span className="flex w-full items-center justify-between">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-primary-soft text-primary">
                  <Icon className="h-4.5 w-4.5" />
                </span>
                {has && (
                  <span className="inline-flex items-center gap-0.5 rounded-md bg-success-soft px-1.5 py-0.5 text-[11px] font-medium text-success">
                    <Check className="h-3 w-3" /> Added
                  </span>
                )}
              </span>
              <span className="min-w-0">
                <span className="block text-[14px] leading-snug font-medium">{t.name}</span>
                <span className="block truncate text-[12px] text-fg-3">{t.tamil}</span>
              </span>
              <span className="mt-auto text-[11.5px] text-fg-2">
                {describeRepeat(t.repeat, t.everyMonths)} · {describeLead(t.leadDays).replace("Reminder ", "")}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const LEAD_CHOICES = [0, 1, 2, 3, 5, 7, 10, 14, 15, 21, 30, 45, 60];
type VaultMode = "none" | "create" | "link";

function TemplateForm({ tpl, onBack, onDone }: { tpl: LifeAdminTemplate; onBack: () => void; onDone: () => void }) {
  const tz = useTz();
  const { data: me } = useMe();
  const currency = me?.settings.currency ?? "INR";
  const today = dayKey(new Date(), tz);
  const [title, setTitle] = useState(tpl.title);
  const [due, setDue] = useState(() => suggestDueDate(tpl.due, today));
  const [amount, setAmount] = useState("");
  const repeatChoices = tpl.repeatChoices ?? [{ repeat: tpl.repeat, everyMonths: tpl.everyMonths }];
  const [repeat, setRepeat] = useState(`${tpl.repeat}:${tpl.everyMonths ?? 1}`);
  const [lead, setLead] = useState(tpl.leadDays);
  const [vaultMode, setVaultMode] = useState<VaultMode>("none");
  const [vaultTitle, setVaultTitle] = useState(tpl.vault?.title ?? "");
  const [vaultValues, setVaultValues] = useState<string[]>(() => (tpl.vault?.fields ?? []).map(() => ""));
  const [linkId, setLinkId] = useState("");
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { data: vault } = useApi<{ items: { id: string; title: string; category: string }[] }>(vaultMode === "link" ? "/api/vault" : null);

  const [rKind, rMonths] = repeat.split(":") as [TemplateRepeat, string];
  const reminder = due ? leadReminderAt(due, lead, tz) : null;
  const leadChoices = [...new Set([...LEAD_CHOICES, tpl.leadDays])].sort((a, b) => a - b);
  const vaultProblems = (tpl.vault?.fields ?? []).map((f, i) => (vaultValues[i] ? fieldProblem(f.label, vaultValues[i]!) : null));
  const Icon = ICONS[tpl.icon];

  const submit = async () => {
    const errs: Record<string, string> = {};
    if (!title.trim()) errs.title = "Give it a title";
    if (!due) errs.due = "Pick the due date";
    const minor = amount.trim() ? parseAmount(amount, currency) : null;
    if (amount.trim() && minor === null) errs.amount = "Enter an amount like 1200 or 1,250.50";
    if (vaultMode === "create" && !vaultValues.some((v) => v.trim())) errs.vault = "Fill in at least one detail, or choose “Don't save”";
    if (vaultMode === "create" && vaultProblems.some(Boolean)) errs.vault = vaultProblems.find(Boolean)!;
    if (vaultMode === "link" && !linkId) errs.vault = "Pick a vault entry";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const res = await api.post<{ item: WireTask; vaultCreated: boolean }>("/api/tasks/templates", {
        key: tpl.key,
        title: title.trim(),
        dueDate: due,
        amount: minor,
        repeat: rKind,
        everyMonths: rKind === "MONTHLY" ? Number(rMonths) || 1 : null,
        leadDays: lead,
        vault:
          vaultMode === "create"
            ? { mode: "create", category: tpl.vault!.category, title: vaultTitle.trim() || tpl.vault!.title, fields: tpl.vault!.fields.map((f, i) => ({ label: f.label, value: vaultValues[i] ?? "", sensitive: !!f.sensitive })) }
            : vaultMode === "link"
              ? { mode: "link", id: linkId }
              : { mode: "none" },
      });
      refresh("/api/tasks", "/api/reminders", "/api/vault", ...SUMMARY_KEYS);
      toast.success(`${res.item.title} added${res.vaultCreated ? " · details saved to the vault" : ""}`, { action: { label: "Open", onClick: () => openTaskDialog({ id: res.item.id }) } });
      onDone();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <button type="button" onClick={onBack} aria-label="Back to templates" className="-ml-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-fg-2 hover:bg-surface-2">
          <ArrowLeft className="h-4.5 w-4.5" />
        </button>
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
          <Icon className="h-5 w-5" />
        </span>
        <p className="min-w-0 text-[13px] text-fg-2">{tpl.hint}</p>
      </div>

      <Field label="Title" error={errors.title}>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
      </Field>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Due date" error={errors.due}>
          <Input type="date" value={due} min={today} onChange={(e) => setDue(e.target.value)} />
        </Field>
        <Field label={`Amount (${currencySymbol(currency)})`} error={errors.amount} hint={errors.amount ? undefined : "Optional"}>
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={tpl.amountHint ? `e.g. ${tpl.amountHint}` : "Amount"} aria-label="Amount" />
        </Field>
        <Field label="Repeats">
          <Select value={repeat} onChange={(e) => setRepeat(e.target.value)}>
            {repeatChoices.map((c) => (
              <option key={`${c.repeat}:${c.everyMonths ?? 1}`} value={`${c.repeat}:${c.everyMonths ?? 1}`}>
                {describeRepeat(c.repeat, c.everyMonths)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Remind me">
          <Select value={String(lead)} onChange={(e) => setLead(Number(e.target.value))}>
            {leadChoices.map((d) => (
              <option key={d} value={d}>
                {d === 0 ? "On the day" : `${d} day${d === 1 ? "" : "s"} before`}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <p className="-mt-1 text-[12.5px] text-fg-3">
        {due
          ? reminder
            ? `Reminder ${reminder.toLocaleString("en-IN", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}, then the next one is set up when you mark it done.`
            : "That's too soon for an early reminder; you'll still see it as due and overdue."
          : null}
      </p>

      <fieldset className="flex flex-col gap-2.5 rounded-[14px] border border-line p-3">
        <legend className="flex items-center gap-1.5 px-1 text-[13px] font-medium text-fg-2">
          <KeyRound className="h-3.5 w-3.5" /> Vault
        </legend>
        {tpl.vaultNote && <p className="text-[12.5px] text-fg-3">{tpl.vaultNote}</p>}
        <div role="radiogroup" aria-label="Vault" className="grid grid-cols-3 gap-1 rounded-[10px] bg-surface-2 p-0.5">
          {(["none", ...(tpl.vault ? ["create"] : []), "link"] as VaultMode[]).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={vaultMode === m}
              onClick={() => setVaultMode(m)}
              className={cn("h-9 rounded-lg text-[12.5px] font-medium", vaultMode === m ? "bg-surface shadow-card" : "text-fg-2 hover:text-fg")}
            >
              {m === "none" ? "Don't save" : m === "create" ? "Save details" : "Link existing"}
            </button>
          ))}
        </div>
        {vaultMode === "create" && tpl.vault && (
          <div className="flex flex-col gap-2.5">
            <Field label="Vault entry name">
              <Input value={vaultTitle} onChange={(e) => setVaultTitle(e.target.value)} maxLength={120} />
            </Field>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {tpl.vault.fields.map((f, i) => (
                <Field key={f.label} label={f.label} error={vaultProblems[i] ?? undefined} hint={f.sensitive && !vaultProblems[i] ? "Hidden until you reveal it" : undefined}>
                  <Input
                    value={vaultValues[i] ?? ""}
                    onChange={(e) => setVaultValues((v) => v.map((x, j) => (j === i ? e.target.value : x)))}
                    placeholder={f.placeholder}
                    autoComplete="off"
                  />
                </Field>
              ))}
            </div>
            <p className="text-[12px] text-fg-3">Encrypted in your vault and linked to this task. Passwords, PINs and card numbers aren&apos;t accepted.</p>
          </div>
        )}
        {vaultMode === "link" && (
          <Select value={linkId} onChange={(e) => setLinkId(e.target.value)} aria-label="Vault entry">
            <option value="">{vault ? (vault.items.length ? "Choose an entry…" : "Your vault is empty") : "Loading…"}</option>
            {(vault?.items ?? []).map((v) => (
              <option key={v.id} value={v.id}>
                {v.title} · {v.category}
              </option>
            ))}
          </Select>
        )}
        {errors.vault && <p className="text-xs text-danger">{errors.vault}</p>}
      </fieldset>

      <div className="sticky bottom-0 -mx-5 -mb-4 flex items-center gap-2 border-t border-line bg-surface px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        <Button variant="ghost" onClick={onBack} className="mr-auto">
          Back
        </Button>
        <Button size="lg" loading={saving} onClick={() => void submit()}>
          Add task
        </Button>
      </div>
    </div>
  );
}
