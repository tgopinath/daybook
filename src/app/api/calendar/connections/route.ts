import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { isDemoEmail } from "@/lib/demo-mode";
import { CS_NEEDS_MIGRATION, isMissingSyncTable } from "@/lib/calendar-sync/engine";
import { ENV_NEEDED, PROVIDERS, PROVIDER_LABEL, providerConfig } from "@/lib/calendar-sync/providers";

export const dynamic = "force-dynamic";

/** GET → each provider: set up on the server?, connected?, last sync and error. */
export const GET = route(async ({ user }) => {
  const providers = PROVIDERS.map((id) => ({ id, label: PROVIDER_LABEL[id], configured: !!providerConfig(id), needs: providerConfig(id) ? null : ENV_NEEDED[id] }));
  if (isDemoEmail(user.email)) return { available: false, reason: "Connecting real calendars isn't available in the demo.", providers, items: [] };
  try {
    const rows = await db.calendarConnection.findMany({
      where: { userId: user.id },
      select: { id: true, provider: true, accountEmail: true, lastSyncedAt: true, lastError: true, createdAt: true, _count: { select: { links: true } } },
    });
    return { available: true, providers, items: rows.map(({ _count, ...r }) => ({ ...r, linked: _count.links })) };
  } catch (err) {
    if (isMissingSyncTable(err)) return { available: false, reason: CS_NEEDS_MIGRATION, providers, items: [] };
    throw err;
  }
});
