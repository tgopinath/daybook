import { describe, expect, it } from "vitest";
import { applyResult, distanceMetres, evaluate, parseCoords, type PlaceReminder } from "./places";

const shop: PlaceReminder = {
  id: "1", title: "Buy milk", place: "Corner shop", lat: 12.9716, lng: 77.5946, radius: 200,
  repeat: true, active: true, armed: true, lastFiredAt: null, createdAt: "2026-12-15T00:00:00Z",
};
// ~111 m per 0.001° of latitude
const at = (dLat: number, accuracy = 20) => ({ lat: shop.lat + dLat, lng: shop.lng, accuracy });

describe("place reminders", () => {
  it("measures distance", () => {
    expect(distanceMetres(shop, at(0.001))).toBeGreaterThan(105);
    expect(distanceMetres(shop, at(0.001))).toBeLessThan(115);
  });

  it("fires on arrival, then waits until you leave before firing again", () => {
    expect(evaluate(shop, at(0.005))).toBeNull(); // ~550 m away
    expect(evaluate(shop, at(0.001))).toBe("fire");
    const fired = applyResult(shop, "fire", new Date("2026-12-15T10:00:00Z"));
    expect(fired).toMatchObject({ armed: false, active: true, lastFiredAt: "2026-12-15T10:00:00.000Z" });
    expect(evaluate(fired, at(0.001))).toBeNull();
    expect(evaluate(fired, at(0.0021))).toBeNull(); // just outside, inside the margin
    expect(evaluate(fired, at(0.003))).toBe("rearm");
  });

  it("switches one-off reminders off after firing", () => {
    expect(applyResult({ ...shop, repeat: false }, "fire").active).toBe(false);
  });

  it("ignores vague readings", () => {
    expect(evaluate(shop, at(0, 2000))).toBeNull();
  });

  it("reads coordinates and map links", () => {
    expect(parseCoords("12.9716, 77.5946")).toEqual({ lat: 12.9716, lng: 77.5946 });
    expect(parseCoords("https://www.google.com/maps/place/X/@51.5007,-0.1246,17z")).toEqual({ lat: 51.5007, lng: -0.1246 });
    expect(parseCoords("https://maps.apple.com/?ll=48.8584,2.2945&q=Eiffel")).toEqual({ lat: 48.8584, lng: 2.2945 });
    expect(parseCoords("somewhere nice")).toBeNull();
    expect(parseCoords("123, 45")).toBeNull();
  });
});
