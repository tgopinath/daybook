// "Remind me when I'm near X": place reminders.
// A web app can only check where you are while it's open, so these live on this
// device (localStorage) and are checked by PlaceWatcher while My Diary is open.

export type PlaceReminder = {
  id: string;
  title: string;
  place: string;
  lat: number;
  lng: number;
  radius: number; // metres
  repeat: boolean; // every arrival, or once
  active: boolean;
  armed: boolean; // false after firing until you leave the area
  lastFiredAt: string | null;
  createdAt: string;
};

export const PLACES_KEY = "pad-place-reminders";
export const PLACES_EVENT = "pad:places";
export const RADII = [100, 200, 500, 1000, 2000];

/** Great-circle distance in metres (haversine). */
export function distanceMetres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Extra distance past the radius before a reminder re-arms, so GPS jitter at the edge doesn't fire it twice. */
export const rearmMargin = (radius: number) => Math.max(50, radius * 0.25);

/**
 * Given a new position, what happens to one reminder: fire it, re-arm it, or nothing.
 * Readings less accurate than twice the radius (at least 400 m) are ignored.
 */
export function evaluate(r: PlaceReminder, pos: { lat: number; lng: number; accuracy: number }): "fire" | "rearm" | null {
  if (!r.active) return null;
  if (pos.accuracy > Math.max(400, r.radius * 2)) return null;
  const d = distanceMetres(r, pos);
  if (r.armed && d <= r.radius) return "fire";
  if (!r.armed && d > r.radius + rearmMargin(r.radius)) return "rearm";
  return null;
}

/** Applies an evaluation result. One-off reminders switch off after firing. */
export function applyResult(r: PlaceReminder, result: "fire" | "rearm", now = new Date()): PlaceReminder {
  if (result === "rearm") return { ...r, armed: true };
  return { ...r, armed: false, lastFiredAt: now.toISOString(), active: r.repeat };
}

/** Accepts "12.9716, 77.5946" or a Google / Apple / OpenStreetMap link containing coordinates. */
export function parseCoords(input: string): { lat: number; lng: number } | null {
  const s = decodeURIComponent(input.trim());
  const pats = [/@(-?\d{1,3}\.\d+),\s*(-?\d{1,3}\.\d+)/, /[?&](?:q|ll|query|mlat)=(-?\d{1,3}\.\d+)(?:,|%2C|&mlon=)\s*(-?\d{1,3}\.\d+)/i, /^(-?\d{1,3}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)$/];
  for (const p of pats) {
    const m = p.exec(s);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
  }
  return null;
}

export function loadPlaces(): PlaceReminder[] {
  try {
    const raw = localStorage.getItem(PLACES_KEY);
    const list = raw ? (JSON.parse(raw) as PlaceReminder[]) : [];
    return Array.isArray(list) ? list.filter((r) => r && typeof r.lat === "number" && typeof r.lng === "number") : [];
  } catch {
    return [];
  }
}

export function savePlaces(list: PlaceReminder[]) {
  try {
    localStorage.setItem(PLACES_KEY, JSON.stringify(list));
  } catch {}
  window.dispatchEvent(new Event(PLACES_EVENT));
}

export function fmtDistance(m: number) {
  return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
}
