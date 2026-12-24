import { describe, expect, it } from "vitest";
import { msg } from "@/lib/i18n";
import { appraisalListError, courierListError } from "./item-list-limits";

describe("market item list limits", () => {
  it("counts the entire UTF-8 payload including surrounding whitespace", () => {
    const limit = "中".repeat(10922) + "AB";
    expect(appraisalListError(limit)).toBe("");
    expect(appraisalListError(limit + " ")).toBe(
      msg("物品清单不能超过 32,768 字节"),
    );
    const rows = Array(100).fill("中".repeat(110)).join("\n");
    expect(appraisalListError(rows)).toBe(msg("物品清单不能超过 32,768 字节"));
  });

  it("counts only non-empty lines and allows exactly 100", () => {
    const items = "三钛合金\t1\r\n  \r\n".repeat(100);
    expect(appraisalListError(items)).toBe("");
    expect(appraisalListError(items + "三钛合金")).toBe(
      msg("清单过长，最多 100 行"),
    );
  });

  it("checks the encoded JSON envelope for heavily escaped text", () => {
    expect(appraisalListError('"'.repeat(32768))).toBe(
      msg("清单过长，请拆分后估价"),
    );
  });
});

describe("courier item list limits", () => {
  it("counts Unicode code points, not UTF-16 code units", () => {
    const items = "𠮷".repeat(100000);
    expect(courierListError("  " + items + "\n")).toBe("");
    expect(courierListError(items + "A")).toBe(
      msg("物品清单不能超过 100,000 个字符"),
    );
    expect(courierListError("A".repeat(100001))).toBe(
      msg("物品清单不能超过 100,000 个字符"),
    );
  });

  it("counts blank lines between items but not before or after them", () => {
    const items = "A" + "\n".repeat(4999) + "B";
    expect(courierListError("\n" + items + "\n\n")).toBe("");
    expect(courierListError(items + "\nC")).toBe(
      msg("物品清单不能超过 5,000 行"),
    );
  });
});
