"use client";
import Link from "next/link";
import { use, useState } from "react";
import { useRouter } from "next/navigation";
import { Users, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Skeleton } from "@/components/ui/misc";
import { toastError } from "@/components/ui/toast";
import { api, useApi } from "@/lib/client";

type Preview = { kind: "team" | "list"; role: "editor" | "viewer"; from: string; name: string; color: string | null; targetId: string | null; state: "ok" | "expired" | "revoked" | "used" };

const GONE = { expired: "This invite has expired.", revoked: "This invite was cancelled.", used: "This invite has already been used." };

/** /invite/<token>: accept an invite to a shared list or a team (signed-in; the sign-in page brings you back here). */
export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const { data, error } = useApi<{ item: Preview }>(`/api/invites/token/${encodeURIComponent(token)}`, { revalidateOnFocus: false });
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const p = data?.item;

  async function accept() {
    setBusy(true);
    try {
      const { item } = await api.post<{ item: { kind: "team" | "list"; id: string } }>(`/api/invites/token/${encodeURIComponent(token)}`);
      router.replace(item.kind === "list" ? `/shared/${item.id}` : "/shared");
    } catch (err) {
      toastError(err);
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto mt-6 w-full max-w-[460px]">
      <Card className="p-6">
        {error ? (
          <>
            <h1 className="font-display text-[22px] font-semibold">Invite not found</h1>
            <p className="mt-2 text-[14px] text-fg-2">{error.message}. The link may be wrong or cancelled.</p>
          </>
        ) : !p ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <>
            <div className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-primary-soft text-primary">{p.kind === "team" ? <UsersRound className="h-6 w-6" /> : <Users className="h-6 w-6" />}</div>
            <h1 className="font-display text-[22px] font-semibold">
              {p.from} invited you to {p.kind === "team" ? "the team" : "the list"} “{p.name}”
            </h1>
            <p className="mt-2 text-[14px] text-fg-2">
              {p.kind === "team" ? "You'll be able to open the lists shared with this team" : "You'll be able to see this list"}
              {p.role === "editor" ? ", add tasks, assign them and tick them off." : " (view only)."} Your own diary stays private.
            </p>
            {p.state === "ok" ? (
              <Button size="lg" className="mt-5 w-full" loading={busy} onClick={() => void accept()}>
                Join
              </Button>
            ) : (
              <>
                <p className="mt-4 rounded-[10px] bg-surface-2 px-3 py-2 text-[14px] text-fg-2">{GONE[p.state]} Ask {p.from} for a new one.</p>
                <Button variant="outline" className="mt-3 w-full" onClick={() => void accept()} loading={busy}>
                  I&apos;m already in it, open it
                </Button>
              </>
            )}
          </>
        )}
        <Link href="/shared" className="mt-4 block text-center text-[13px] text-fg-3 hover:text-fg">
          Go to Shared
        </Link>
      </Card>
    </div>
  );
}
