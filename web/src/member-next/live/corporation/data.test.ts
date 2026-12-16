import { describe, it, expect } from "vitest";
import type { Event, Entry } from "@/modules/attendance/api";
import type { Structure } from "@/modules/structures/api";
import {
  eventPage,
  eventStage,
  fleetMix,
  buildingList,
  fuelAlert,
  fuelLevel,
  paneSize,
} from "./data";
const now = Date.parse("2026-12-15T15:30:00Z");
const after = (hours: number) => new Date(now + hours * 3600000).toISOString();
const event = (id: string, start: number, closed = false) =>
  ({
    id,
    title: "巡逻 " + id,
    state: closed ? "closed" : "open",
    starts_at: after(start),
  }) as Event;
const building = (id: string, corp: string, hours?: number) =>
  ({
    id,
    corporation_id: corp,
    name: "星港 " + id,
    type_id: "35832",
    kind: "upwell",
    solar_system_name: "Jita",
    type_name: "空堡",
    fuel_expires: hours === undefined ? undefined : after(hours),
  }) as Structure;
describe("corporation pages", () => {
  it("groups active, planned and historical events without overriding backend state", () => {
    const events = [
      event("5", -15, true),
      event("3", 5),
      event("1", -1),
      event("2", 1),
      event("4", -12, true),
    ];
    expect(eventPage(events, "", "", now).map((e) => e.id)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
    ]);
    expect(events[0].id).toBe("5");
    expect(eventStage(event("7", 0), now)).toBe("active");
    expect(eventStage(event("8", 3, true), now)).toBe("closed");
  });
  it("filters by title and number on the current page and clears unmatched results", () => {
    const rows = [event("62", 10), event("63", -1)];
    expect(eventPage(rows, "upcoming", "巡逻 62", now)).toEqual([rows[0]]);
    expect(eventPage(rows, "active", "62", now)).toEqual([]);
  });
  it("counts each present ship once and excludes cancelled or unknown pilots from ship groups", () => {
    const row = {
      present: true,
      character_id: "1",
      ship_type_id: "626",
      ship_name: "狂怒者级",
    } as Entry;
    expect(
      fleetMix([
        row,
        row,
        { ...row, character_id: "2", present: false },
        { ...row, character_id: "3", ship_type_id: "0" },
        { ...row, character_id: "4" },
      ]),
    ).toEqual([{ id: "626", name: "狂怒者级", count: 2 }]);
    expect(fleetMix([])).toEqual([]);
  });
  it("distinguishes missing fuel information from expiry at the exact thresholds", () => {
    expect(fuelLevel(undefined, now)).toBe("unknown");
    expect(fuelLevel("invalid", now)).toBe("unknown");
    expect(fuelAlert(building("1", "2"), now)).toBe(false);
    expect([0, 24, 24.1, 72, 73].map((n) => fuelLevel(after(n), now))).toEqual([
      "expired",
      "critical",
      "warning",
      "warning",
      "normal",
    ]);
  });
  it("never broadens a requested corporation when it is not returned by the service", () => {
    const rows = [building("1", "2", 1), building("2", "3", 1)];
    expect(buildingList(rows, "7", "", "", false, now)).toEqual([]);
    expect(
      buildingList(rows, "2", "upwell:35832", "jita 空堡", false, now),
    ).toEqual([rows[0]]);
    expect(buildingList(rows, "2", "pos:35832", "", false, now)).toEqual([]);
  });
  it("prioritizes expired structures while preserving unreported dates outside alert mode", () => {
    const rows = [
      building("3", "2"),
      building("1", "2", 12),
      building("2", "2", -24),
    ];
    expect(buildingList(rows, "", "", "", true, now).map((x) => x.id)).toEqual([
      "2",
      "1",
    ]);
    expect(buildingList(rows, "", "", "", false, now).map((x) => x.id)).toEqual(
      ["2", "1", "3"],
    );
  });
  it("retains distinct bounded pane sizes on small desktops and 4K", () => {
    expect(paneSize(1600, "events").width).toBe(340);
    expect(paneSize(1600, "members").width).toBe(448);
    expect(paneSize(840, "members", 710).width).toBe(378);
    expect(paneSize(840, "events", 460).width).toBe(336);
    expect(paneSize(3500, "members").width).toBe(720);
    expect(paneSize(3500, "events", 40).width).toBe(288);
  });
});
