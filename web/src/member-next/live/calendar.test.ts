import { describe, expect, it } from "vitest";
import { calendarTarget, shiftMonth } from "./calendar";
import { earliestDay } from "./period";

describe("wallet calendar keyboard", () => {
  const today = "2026-03-04";
  const press = (day: string, key: string, shift = false) =>
    calendarTarget(day, key, shift, today);

  it("moves by local days across a year and a clock change", () => {
    expect(press("2025-01-01", "ArrowLeft")).toBe("2024-12-31");
    expect(press("2024-12-31", "ArrowRight")).toBe("2025-01-01");
    expect(press("2025-03-13", "ArrowUp")).toBe("2025-03-06");
    expect(press("2025-03-06", "ArrowDown")).toBe("2025-03-13");
  });

  it("starts on Monday and ends on Sunday across month boundaries", () => {
    expect(press("2024-03-31", "Home")).toBe("2024-03-25");
    expect(press("2024-02-29", "End")).toBe("2024-03-03");
    expect(press("2024-03-25", "Home")).toBe("2024-03-25");
  });

  it("clamps to the actual last day of a short month and leap year", () => {
    expect(press("2024-03-31", "PageUp")).toBe("2024-02-29");
    expect(press("2025-01-31", "PageDown")).toBe("2025-02-28");
    expect(press("2024-02-29", "PageUp", true)).toBe("2023-02-28");
    expect(press("2024-02-29", "PageDown", true)).toBe("2025-02-28");
    expect(shiftMonth("2024-12-13", 1, today)).toBe("2025-01-13");
  });

  it("never focuses a disabled cell outside the allowed dates", () => {
    expect(press(earliestDay, "Home")).toBe(earliestDay);
    expect(press("1970-01-05", "PageUp", true)).toBe(earliestDay);
    expect(press("2026-02-28", "PageDown")).toBe(today);
    expect(press("2026-03-02", "End")).toBe(today);
    expect(press(today, "ArrowRight")).toBe(today);
  });

  it("leaves activation, dismissal, tabbing and other shortcuts alone", () => {
    for (const key of ["Tab", "Enter", " ", "Escape", "Backspace"])
      expect(press(today, key)).toBeUndefined();
    expect(press(today, "ArrowLeft", true)).toBeUndefined();
  });
});
