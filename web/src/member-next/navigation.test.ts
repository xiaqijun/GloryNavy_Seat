import { describe, it, expect } from "vitest";
import { memberNavigation } from "./navigation";
import { inSample, sampleNavigation } from "./preview/catalog";

describe("member navigation", () => {
  it("uses the registered menu, leaving the account and loan dashboard off the sidebar", () => {
    const nav = sampleNavigation("admin");
    const entries = [
      ...nav.top,
      ...nav.sections.flatMap((g) => g.items),
      ...nav.footer,
    ];
    expect(nav.byPath.size).toBe(28);
    expect(new Set(entries.map((e) => e.path)).size).toBe(26);
    expect(nav.top.map((p) => p.path)).toEqual(["/workspace", "/approvals"]);
    expect(nav.footer.map((p) => p.path)).toEqual(["/feedback", "/help"]);
    expect(nav.sections.map((g) => g.id)).toEqual([
      "corporation",
      "operations",
      "finance",
      "benefits",
      "tools",
      "administration",
    ]);
    expect(entries.some((e) => e.path === "/account")).toBe(false);
    expect(nav.destination(nav.byPath.get("/loans/operations")!)).toBe(
      "/loans",
    );
  });
  it("keeps an available route when the optional destination is absent", () => {
    const loan = sampleNavigation("admin").byPath.get("/loans/operations")!;
    const nav = memberNavigation([loan]);
    expect(nav.sections.map((s) => s.id)).toEqual(["finance"]);
    expect(nav.destination(loan)).toBe(loan.path);
    expect(memberNavigation([]).sections).toEqual([]);
  });
  it("filters simulated users before deriving links and groups", () => {
    const reviewer = sampleNavigation("reviewer");
    const member = sampleNavigation("member");
    expect(reviewer.byPath.has("/approvals")).toBe(true);
    expect(member.byPath.has("/approvals")).toBe(false);
    for (const nav of [member, reviewer]) {
      expect(nav.byPath.has("/members")).toBe(false);
      expect(nav.byPath.has("/access")).toBe(false);
      expect(nav.sections.some((g) => g.id === "administration")).toBe(false);
      expect(nav.byPath.has("/wallet")).toBe(true);
      expect(nav.byPath.has("/account")).toBe(true);
    }
    expect(inSample({ administratorOnly: true }, "reviewer")).toBe(false);
    // Simulate an incoming permission that this version does not yet recognize.
    const future = { permission: "unknown" };
    expect(inSample(future, "admin")).toBe(false);
  });
});
