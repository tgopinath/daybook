"use client";
import { useEffect, useRef } from "react";
import { toast } from "@/components/ui/toast";
import { applyResult, evaluate, loadPlaces, PLACES_EVENT, PLACES_KEY, savePlaces } from "@/lib/places";

/** Starts watching only when location is already allowed, so opening the app never pops a prompt. */
async function locationAllowed() {
  try {
    const st = await navigator.permissions?.query({ name: "geolocation" as PermissionName });
    return st?.state === "granted";
  } catch {
    return false;
  }
}

async function alert(title: string, body: string) {
  toast.info(`${title} · ${body}`, { duration: 12_000 });
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg) await reg.showNotification(title, { body, icon: "/icon.svg", badge: "/icon.svg", tag: `place:${title}`, data: { link: "/reminders?tab=places" } });
      else new Notification(title, { body, icon: "/icon.svg" });
    }
    navigator.vibrate?.([120, 60, 120]);
  } catch {
    /* the toast is enough */
  }
}

/**
 * Checks place reminders against this device's location while My Diary is open.
 * Browsers don't let web apps track location in the background, so nothing fires when the app is closed.
 */
export function PlaceWatcher() {
  const watchId = useRef<number | null>(null);

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    let cancelled = false;

    const stop = () => {
      if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    };

    const sync = async () => {
      const wanted = loadPlaces().some((r) => r.active);
      if (!wanted) return stop();
      if (watchId.current !== null || !(await locationAllowed()) || cancelled) return;
      watchId.current = navigator.geolocation.watchPosition(
        (p) => {
          const pos = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy };
          const list = loadPlaces();
          let changed = false;
          const next = list.map((r) => {
            const res = evaluate(r, pos);
            if (!res) return r;
            changed = true;
            if (res === "fire") void alert(r.title, `You're near ${r.place}`);
            return applyResult(r, res);
          });
          if (changed) savePlaces(next);
        },
        () => stop(), // permission revoked or unavailable; PlaceReminders shows the state
        { enableHighAccuracy: true, maximumAge: 30_000, timeout: 60_000 },
      );
    };

    void sync();
    const onStorage = (e: StorageEvent) => e.key === PLACES_KEY && void sync();
    const onChange = () => void sync();
    window.addEventListener(PLACES_EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      cancelled = true;
      stop();
      window.removeEventListener(PLACES_EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return null;
}
