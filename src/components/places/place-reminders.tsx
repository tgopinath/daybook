"use client";
import { useEffect, useState } from "react";
import { Crosshair, LocateFixed, MapPin, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Switch } from "@/components/ui/input";
import { Card, EmptyState } from "@/components/ui/misc";
import { toast } from "@/components/ui/toast";
import { distanceMetres, fmtDistance, loadPlaces, parseCoords, PLACES_EVENT, RADII, savePlaces, type PlaceReminder } from "@/lib/places";

type Perm = "granted" | "prompt" | "denied" | "unsupported";

function usePlaces() {
  const [list, setList] = useState<PlaceReminder[]>([]);
  useEffect(() => {
    const load = () => setList(loadPlaces());
    load();
    window.addEventListener(PLACES_EVENT, load);
    window.addEventListener("storage", load);
    return () => {
      window.removeEventListener(PLACES_EVENT, load);
      window.removeEventListener("storage", load);
    };
  }, []);
  return list;
}

function useLocationPermission(): [Perm, () => void] {
  const [perm, setPerm] = useState<Perm>("prompt");
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!navigator.geolocation) return setPerm("unsupported");
    let status: PermissionStatus | null = null;
    const onChange = () => status && setPerm(status.state as Perm);
    navigator.permissions
      ?.query({ name: "geolocation" as PermissionName })
      .then((s) => {
        status = s;
        setPerm(s.state as Perm);
        s.addEventListener("change", onChange);
      })
      .catch(() => {});
    return () => status?.removeEventListener("change", onChange);
  }, [n]);
  return [perm, () => setN((x) => x + 1)];
}

function locate(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 10_000 }));
}

const geoError = (err: unknown) =>
  (err as GeolocationPositionError)?.code === 1 ? "Location is off for My Diary. Allow it in your browser's site settings." : "Couldn't find where you are. Try again outside or by a window.";

/** Reminders → Places: "remind me when I'm near…" checked on this device while the app is open. */
export function PlaceReminders() {
  const list = usePlaces();
  const [perm, recheck] = useLocationPermission();
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (perm !== "granted" || !list.length) return;
    locate()
      .then((p) => setHere({ lat: p.coords.latitude, lng: p.coords.longitude }))
      .catch(() => {});
  }, [perm, list.length]);

  async function allow() {
    try {
      const p = await locate();
      setHere({ lat: p.coords.latitude, lng: p.coords.longitude });
      toast.success("Location on");
    } catch (err) {
      toast.error(geoError(err));
    }
    recheck();
    window.dispatchEvent(new Event(PLACES_EVENT)); // let the watcher start
  }

  const update = (id: string, patch: Partial<PlaceReminder>) => savePlaces(loadPlaces().map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const remove = (r: PlaceReminder) => {
    const before = loadPlaces();
    savePlaces(before.filter((x) => x.id !== r.id));
    toast.undo("Place reminder deleted", () => savePlaces(before));
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-[14px] border border-warning/30 bg-warning-soft/60 px-4 py-3 sm:flex-row sm:items-center" role="note">
        <MapPin className="hidden h-5 w-5 shrink-0 text-warning-text sm:block" />
        <div className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-fg-2">
          <p className="text-[14px] font-semibold text-fg">Only while My Diary is open</p>
          Web apps can&apos;t check your location in the background, so these work only while the app is open on this device, and they&apos;re saved on this device only. For anything you
          mustn&apos;t miss, add a timed reminder too.
        </div>
        {perm === "prompt" && list.length > 0 && (
          <Button size="sm" onClick={() => void allow()}>
            <LocateFixed className="h-3.5 w-3.5" /> Allow location
          </Button>
        )}
      </div>
      {perm === "denied" && <p className="px-1 text-[13px] text-danger">Location is blocked for My Diary. Allow it in your browser&apos;s site settings to use place reminders.</p>}
      {perm === "unsupported" && <p className="px-1 text-[13px] text-fg-2">This browser can&apos;t share your location.</p>}

      {list.length === 0 ? (
        <Card>
          <EmptyState
            icon={MapPin}
            title="No place reminders"
            description="Get a nudge when you're near a shop, the office or home, like “Buy milk near the corner shop”."
            action={
              <Button onClick={() => setAdding(true)} disabled={perm === "unsupported"}>
                <Plus className="h-4 w-4" /> Add place reminder
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <Card className="p-1.5">
            <ul className="flex flex-col">
              {list.map((r) => (
                <li key={r.id} className="flex items-center gap-3 rounded-[10px] px-2.5 py-2.5 hover:bg-surface-2/60">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
                    <MapPin className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={r.active ? "truncate text-[14px] text-fg" : "truncate text-[14px] text-fg-3"}>{r.title}</p>
                    <p className="truncate text-[12px] text-fg-3">
                      Near {r.place} · within {fmtDistance(r.radius)} · {r.repeat ? "every time" : "once"}
                      {here && ` · ${fmtDistance(distanceMetres(r, here))} away`}
                    </p>
                  </div>
                  <Switch checked={r.active} onChange={(v) => update(r.id, { active: v, armed: true })} label={r.active ? "On" : "Off"} />
                  <Button variant="ghost" size="icon-sm" aria-label={`Delete ${r.title}`} onClick={() => remove(r)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
          <Button variant="outline" className="self-start" onClick={() => setAdding(true)} disabled={perm === "unsupported"}>
            <Plus className="h-4 w-4" /> Add place reminder
          </Button>
        </>
      )}

      <AddPlaceDialog open={adding} onOpenChange={setAdding} onAdded={() => perm === "prompt" && recheck()} />
    </div>
  );
}

function AddPlaceDialog({ open, onOpenChange, onAdded }: { open: boolean; onOpenChange: (o: boolean) => void; onAdded: () => void }) {
  const [title, setTitle] = useState("");
  const [place, setPlace] = useState("");
  const [coordsText, setCoordsText] = useState("");
  const [radius, setRadius] = useState(200);
  const [repeat, setRepeat] = useState(true);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setPlace("");
    setCoordsText("");
    setRadius(200);
    setRepeat(true);
    setError(null);
  }, [open]);

  async function useHere() {
    setLocating(true);
    setError(null);
    try {
      const p = await locate();
      setCoordsText(`${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`);
      if (!place) setPlace("Here");
    } catch (err) {
      setError(geoError(err));
    } finally {
      setLocating(false);
    }
  }

  function save() {
    const c = parseCoords(coordsText);
    if (!title.trim()) return setError("Add what to remind you about");
    if (!c) return setError("Use where you are now, or paste coordinates or a map link");
    const r: PlaceReminder = {
      id: crypto.randomUUID(),
      title: title.trim().slice(0, 200),
      place: place.trim().slice(0, 80) || "this place",
      lat: c.lat,
      lng: c.lng,
      radius,
      repeat,
      active: true,
      armed: true,
      lastFiredAt: null,
      createdAt: new Date().toISOString(),
    };
    savePlaces([r, ...loadPlaces()]);
    toast.success("Place reminder added");
    onAdded();
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Remind me near a place"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={save}>Add</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3.5">
        <Field label="Remind me to">
          <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Buy milk" maxLength={200} />
        </Field>
        <Field label="Place name">
          <Input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Corner shop" maxLength={80} />
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-fg-2">Where</span>
          <div className="flex gap-2">
            <Input value={coordsText} onChange={(e) => setCoordsText(e.target.value)} placeholder="Coordinates or a Google Maps link" aria-label="Coordinates or map link" className="min-w-0 flex-1" />
            <Button variant="outline" loading={locating} onClick={() => void useHere()}>
              {!locating && <Crosshair className="h-4 w-4" />} <span className="hidden sm:inline">Where I am</span>
              <span className="sm:hidden">Here</span>
            </Button>
          </div>
          <span className="text-[12px] text-fg-3">In Google Maps, long-press a spot and copy the numbers, or share the place and paste the link.</span>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Within">
            <Select value={radius} onChange={(e) => setRadius(Number(e.target.value))}>
              {RADII.map((m) => (
                <option key={m} value={m}>
                  {fmtDistance(m)}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex flex-col justify-end pb-1.5">
            <Switch checked={repeat} onChange={setRepeat} label="Every time I arrive" />
          </div>
        </div>
        {error && (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
