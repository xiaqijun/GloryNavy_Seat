import { describe, expect, it } from "vitest";
import { freshCombatSnapshot, publicCombatSnapshot } from "./public-combat";

const time = "2026-02-01T00:03:00.000Z";
const months = ["2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02"]
  .map((month, i) => ({ month, kills: i, value: i === 1 ? null : i * 10 }));
const input = {
  corporation_id: 98530802,
  combat: { months, updated_at: time, stale: false },
};
const now = Date.parse(time);

describe("public combat HTML projection", () => {
  it("retains zero and unavailable values across a year boundary and excludes other fields", () => {
    const record = freshCombatSnapshot({
      ...input,
      online: { characters: 23 },
      combat: { ...input.combat, extra: true, months: months.map(m => ({...m, character_id: 5})) },
    }, now);
    expect(record).toEqual({ corporation_id: 98530802, updated_at: time, months });
    expect(publicCombatSnapshot(record)).toEqual(record);
  });
  it("rejects another corporation, invalid periods, missing counts, stale data and clock skew", () => {
    expect(freshCombatSnapshot({ ...input, corporation_id: 1 }, now)).toBeNull();
    for (const patch of [
      { stale: true }, { updated_at: "2026-03-01T00:03:00Z" },
      { updated_at: "bad" }, { months: months.slice(1) },
      ...[{ month: "2025-08" }, { kills: null }, { kills: -1 }, { kills: 0.5 },
        { value: -1 }, { value: Infinity }].map(change => ({
          months: [{ ...months[0], ...change }, ...months.slice(1)],
        })),
    ]) {
      expect(freshCombatSnapshot({ ...input, combat: { ...input.combat, ...patch } }, now)).toBeNull();
    }
    expect(freshCombatSnapshot(input, now + 31 * 60000)).toBeNull();
    expect(freshCombatSnapshot(input, now - 2 * 60000)).toBeNull();
  });
});
