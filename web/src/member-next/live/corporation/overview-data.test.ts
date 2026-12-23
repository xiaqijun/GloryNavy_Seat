import { describe, expect, it } from "vitest";
import { beijingTime, fuelRemaining, headcountSummary, isOnlineStats, isRecentList } from "./overview-data";

const now = Date.parse("2026-11-30T15:45:00Z");
const date = "2026-11-30";
const report = {
  since: date, until: date, members: [], estimated: true,
  seconds: 120, observed_characters: 1,
  days: [{ date, samples: 2, seconds: 120 }],
};

describe("operations overview", () => {
  it("distinguishes an unsampled interval from an observed zero", () => {
    expect(headcountSummary([{ date, online_members: null }, { date }])).toBeNull();
    expect(headcountSummary([null, 0, 12].map(online_members => ({ date, online_members }))))
      .toEqual({ min: 0, mean: 6, max: 12 });
    expect(headcountSummary([{ date, online_members: 0 }])).toEqual({ min: 0, mean: 0, max: 0 });
  });
  it("accepts the time-only format during deployment but rejects invalid headcounts", () => {
    expect(isOnlineStats(report)).toBe(true);
    expect(isOnlineStats({ ...report, online_members: 1, weeks: [null, 0, 2, 1].map(online_members => ({ date, online_members })) })).toBe(true);
    expect(isOnlineStats({ ...report, online_members: -1 })).toBe(false);
    expect(isOnlineStats({ ...report, days: [{ ...report.days[0], online_members: 0.25 }] })).toBe(false);
    expect(isOnlineStats({ ...report, weeks: [{ date, online_members: "3" }] })).toBe(false);
  });
  it("accepts events with or without notice fields and rejects malformed labels", () => {
    const event = { id: "2", title: "Test", state: "open", starts_at: date, version: "1", participants: 0, can_manage: true, corporation_id: "4" };
    const valid = (extra: object) => isRecentList({ events: [{ ...event, ...extra }], next_cursor: "" });
    expect(valid({})).toBe(true);
    expect(valid({ solar_system: "Jita", doctrine: "Test", commander: "Pilot" })).toBe(true);
    expect(valid({ doctrine: {} })).toBe(false);
  });
  it("uses Beijing time across midnight and bounds the 30-day meter", () => {
    const at = (hours: number) => new Date(now + hours * 3600000).toISOString();
    expect(beijingTime(at(1))).toMatch(/12\/01.*00:45/);
    expect(fuelRemaining(at(15 * 24), now)?.percent).toBe(50);
    expect(fuelRemaining(at(31 * 24), now)?.percent).toBe(100);
    expect(fuelRemaining(at(-1), now)?.percent).toBe(0);
    expect(fuelRemaining(undefined, now)).toBeNull();
    expect(fuelRemaining("invalid", now)).toBeNull();
    expect(beijingTime(undefined)).toBe("—");
  });
});
