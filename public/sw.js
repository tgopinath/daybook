/* My Diary service worker: Web Push notifications and the Today widget (no offline caching). */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function safeLink(link) {
  // Only in-app paths; never follow absolute URLs from a payload.
  return typeof link === "string" && link.startsWith("/") && !link.startsWith("//") ? link : "/";
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "My Diary", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "My Diary";
  const actions = Array.isArray(data.actions) && data.notificationId ? data.actions.slice(0, 2) : [];
  const options = {
    body: data.body || "",
    tag: data.tag || data.notificationId || undefined,
    renotify: !!data.tag,
    icon: "/icon.svg",
    badge: "/icon.svg",
    data: { link: safeLink(data.link), notificationId: data.notificationId || null },
    actions,
    requireInteraction: actions.length > 0,
  };
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, options);
      // Let open tabs refresh the bell immediately.
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      wins.forEach((c) => c.postMessage({ type: "daybook:push" }));
    })(),
  );
});

async function callApi(id, payload) {
  try {
    const res = await fetch(`/api/notifications/${encodeURIComponent(id)}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

self.addEventListener("notificationclick", (event) => {
  const n = event.notification;
  const { link, notificationId } = n.data || {};
  n.close();

  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });

      if (event.action === "snooze" || event.action === "done") {
        if (notificationId) {
          const ok = await callApi(notificationId, { action: event.action });
          if (!ok) {
            // Signed out or offline: open the app so the user can act there.
            if (wins[0]) return wins[0].focus();
            return self.clients.openWindow(safeLink(link));
          }
        }
        wins.forEach((c) => c.postMessage({ type: "daybook:refresh" }));
        return;
      }

      if (notificationId) await callApi(notificationId, { read: true });
      const target = safeLink(link);
      const win = wins.find((c) => "focus" in c);
      if (win) {
        await win.focus();
        win.postMessage({ type: "daybook:navigate", link: target });
        return;
      }
      return self.clients.openWindow(target);
    })(),
  );
});

// ---------------------------------------------------------------- Today widget
// Windows 11 Widgets board shows PWA widgets declared in the manifest's `widgets` list. The board asks
// the service worker to render them: we fetch the Adaptive Card template and today's data (with this
// device's sign-in cookie) and hand both over. Browsers without widget support never fire these events.

async function renderWidget(widget) {
  if (!self.widgets || !widget || !widget.definition) return;
  const def = widget.definition;
  const [template, data] = await Promise.all([
    fetch(def.msAcTemplate || "/widgets/today-template.json").then((r) => r.text()),
    fetch(def.data || "/api/widgets/today", { credentials: "include", cache: "no-store" }).then((r) => r.text()),
  ]);
  await self.widgets.updateByTag(def.tag, { template, data });
}

async function renderAllWidgets() {
  if (!self.widgets) return;
  const w = await self.widgets.getByTag("today");
  if (w) await renderWidget(w);
}

self.addEventListener("widgetinstall", (event) => {
  event.waitUntil(
    (async () => {
      await renderWidget(event.widget);
      // Refresh in the background roughly as often as the manifest asks (`update`, seconds).
      const every = (event.widget.definition.update || 900) * 1000;
      try {
        if (self.registration.periodicSync) await self.registration.periodicSync.register("widget-today", { minInterval: every });
      } catch {
        /* periodic sync not allowed: the widget still refreshes when shown and on Refresh */
      }
    })(),
  );
});

self.addEventListener("widgetresume", (event) => event.waitUntil(renderWidget(event.widget)));

self.addEventListener("widgetclick", (event) => {
  if (event.action === "refresh") event.waitUntil(renderWidget(event.widget));
  else if (event.action === "open") event.waitUntil(self.clients.openWindow("/today"));
});

self.addEventListener("widgetuninstall", (event) => {
  event.waitUntil(
    (async () => {
      try {
        if (self.registration.periodicSync && event.instanceId && event.widget && event.widget.instances.length <= 1) await self.registration.periodicSync.unregister("widget-today");
      } catch {
        /* ignore */
      }
    })(),
  );
});

self.addEventListener("periodicsync", (event) => {
  if (event.tag === "widget-today") event.waitUntil(renderAllWidgets());
});

// The app asks for a refresh after changes (tick a task, add an event) so the widget doesn't lag.
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "daybook:widgets") event.waitUntil(renderAllWidgets());
});
