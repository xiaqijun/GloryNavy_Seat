import { describe, expect, it } from "vitest";
import { parseSecurityAmount, parseWholeISK } from "./security-format";

describe("loan amount input", () => {
  it("keeps cents for principal, but only accepts whole ISK for deposits", () => {
    expect(parseSecurityAmount("5000000000.12")).toBe(500000000012);
    expect(parseWholeISK("5000000000.12")).toBeNull();
    expect(parseWholeISK("1000000")).toBe(100000000);
    expect(parseWholeISK(" 1000000.00 ")).toBe(100000000);
    expect(parseWholeISK("90071992547409")).toBe(9007199254740900);
  });

  it.each(["", "-5", "0", "1e3", "1.001", "90071992547410"])(
    "does not round or coerce invalid input %j",
    (value) => {
      expect(parseSecurityAmount(value)).toBeNull();
      expect(parseWholeISK(value)).toBeNull();
    },
  );
});
