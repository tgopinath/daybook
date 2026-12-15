import type { Metadata } from "next";
import { Check } from "lucide-react";
import { db } from "@/lib/db";
import { hashToken, isMissingTable, looksLikeToken } from "@/lib/share-links";
import type { ListSnapshot } from "@/lib/list-snapshot";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Shared list", robots: { index: false, follow: false }, referrer: "no-referrer" };

async function load(token: string) {
  if (!looksLikeToken(token)) return null;
  try {
    const link = await db.shareLink.findUnique({ where: { tokenHash: hashToken(token) }, select: { kind: true, snapshot: true, snapshotAt: true } });
    if (!link || link.kind !== "list" || !link.snapshot) return null;
    return { snap: link.snapshot as unknown as ListSnapshot, at: link.snapshotAt };
  } catch (err) {
    if (!isMissingTable(err)) console.error(err);
    return null;
  }
}

const PRIORITY: Record<string, string> = { HIGH: "High", MEDIUM: "", LOW: "" };

function fmtDue(due: string, time: string | null) {
  const [y, m, d] = due.split("-").map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  return time ? `${date}, ${time}` : date;
}

/** Public, read-only snapshot of a task list. Anyone with the link can see it; nothing here can be changed. */
export default async function SharedListPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await load(token);

  return (
    <main className="min-h-dvh bg-bg px-4 pt-[max(24px,env(safe-area-inset-top))] pb-[max(32px,env(safe-area-inset-bottom))] sm:px-8 sm:pt-12">
      <div className="mx-auto w-full max-w-[560px]">
        <div className="mb-6 flex items-center gap-2.5">
          <img src="/icon.svg" alt="" className="h-7 w-7" />
          <span className="text-[15px] font-semibold tracking-tight">My Diary</span>
        </div>
        {!data ? (
          <div className="rounded-[14px] border border-line bg-surface p-6 shadow-card">
            <h1 className="font-display text-[22px] font-semibold">This list isn&apos;t shared</h1>
            <p className="mt-2 text-[14px] text-fg-2">The link may be wrong, or its owner has stopped sharing it.</p>
          </div>
        ) : (
          <SharedList snap={data.snap} at={data.at} />
        )}
      </div>
    </main>
  );
}

function SharedList({ snap, at }: { snap: ListSnapshot; at: Date | null }) {
  const open = snap.items.filter((i) => !i.done);
  const done = snap.items.filter((i) => i.done);
  return (
    <>
      <h1 className="font-display text-[26px] font-semibold tracking-tight">{snap.title}</h1>
      <p className="mt-1 text-[13px] text-fg-3">
        Shared by {snap.owner} · read-only{at ? ` · as of ${at.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: snap.tz })}` : ""}
      </p>
      <div className="mt-5 overflow-hidden rounded-[14px] border border-line bg-surface shadow-card">
        {snap.items.length === 0 && <p className="p-6 text-center text-[14px] text-fg-2">Nothing on this list.</p>}
        <ul className="divide-y divide-line">
          {[...open, ...done].map((t, i) => (
            <li key={i} className="flex gap-3 px-4 py-3">
              <span
                aria-label={t.done ? "Done" : "Not done"}
                className={`mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border ${t.done ? "border-primary bg-primary text-on-primary" : "border-line-strong"}`}
              >
                {t.done && <Check className="h-3 w-3" strokeWidth={3} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className={`text-[14px] ${t.done ? "text-fg-3 line-through" : "text-fg"}`}>{t.title}</p>
                {(t.due || PRIORITY[t.priority]) && (
                  <p className="mt-0.5 text-[12px] text-fg-3">
                    {t.due && fmtDue(t.due, t.time)}
                    {t.due && PRIORITY[t.priority] && " · "}
                    {PRIORITY[t.priority] && <span className="text-danger">{PRIORITY[t.priority]} priority</span>}
                  </p>
                )}
                {t.subtasks.length > 0 && (
                  <ul className="mt-1.5 flex flex-col gap-1">
                    {t.subtasks.map((s, j) => (
                      <li key={j} className={`flex items-center gap-2 text-[13px] ${s.done ? "text-fg-3 line-through" : "text-fg-2"}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${s.done ? "bg-fg-3" : "bg-primary"}`} />
                        {s.title}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-4 text-[12px] text-fg-3">This is a snapshot. Changes made after it was shared show up when the owner updates the link.</p>
    </>
  );
}
