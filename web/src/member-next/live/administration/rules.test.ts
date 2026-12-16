import { describe, it, expect } from "vitest";
import { frontendModules } from "@/app/modules";
import { selectPages } from "@/app/module-registry";
import type { CatalogEntry } from "@/modules/exchange/catalog-api";
import type { Reward } from "@/modules/exchange/rewards-api";
import { mayOpen } from "../access";
import { availability, catalogRows, mayRetry, taskPath } from "./rules";

const pages = selectPages(
  frontendModules,
  frontendModules.map((m) => ({
    id: m.id,
    version: "test",
    api_version: m.apiVersion,
  })),
);
const paths = [
  "/system",
  "/community",
  "/reminders",
  "/rewards",
  "/operations",
  "/access",
  "/sync",
  "/sentry",
];
function links(admin = false, manage = false, sync = false) {
  const rules = {
    administrator: admin,
    can_manage: manage,
    can_manage_sync: sync,
  };
  return paths.filter((path) => {
    const page = pages.find((p) => p.path === path);
    return page && mayOpen(page, rules, true);
  });
}
describe("administration", () => {
  it("keeps approval access separate from site management", () =>
    expect(links()).toEqual(["/sentry"]));
  it("does not grant site administration or sync to access managers", () =>
    expect(links(false, true)).toEqual(["/operations", "/access", "/sentry"]));
  it("does not grant access management to sync managers", () =>
    expect(links(false, false, true)).toEqual(["/sync", "/sentry"]));
  it("permits all eight paths for an administrator", () =>
    expect(links(true)).toEqual(paths));
  it("limits retries to available targets outside the queue", () => {
    for (const state of ["running", "queued", "blocked"] as const)
      expect(mayRetry(state, true, false)).toBe(false);
    expect(mayRetry("failed", false, false)).toBe(false);
    expect(mayRetry("failed", true, true)).toBe(false);
    expect(mayRetry("failed", true, false)).toBe(true);
  });
  it("links to the character and state without losing precision", () =>
    expect(
      taskPath({ state: "blocked", character_id: "9007199254740993" }),
    ).toBe("/sync?state=blocked&search=9007199254740993"));
});
const entry: CatalogEntry = {
  name: "巡洋舰",
  id: "1",
  version: "1",
  archived: false,
  content: {
    items: [{ type_id: "626", quantity: 1, name: "Vexor" }],
    fittings: [{ fitting_id: "345", quantity: 1, name: "机动" }],
  },
};
const offer: Reward = {
  id: "1",
  type_id: "626",
  name: "巡洋舰",
  quantity: 1,
  isk_value: 10,
  coins_minor: 100,
  stock: 0,
  enabled: true,
  version: "1",
};
describe("catalog search", () => {
  it("finds named contents by item and fitting identifiers", () => {
    for (const term of ["巡洋", " vExor ", "机动", "345", "626"])
      expect(catalogRows([entry], [offer], term, "listed")).toHaveLength(1);
  });
  it("distinguishes unavailable settings, archived rewards and zero stock", () => {
    expect(availability({ entry })).toBe("unknown");
    expect(availability({ entry, offer })).toBe("listed");
    expect(availability({ entry: { ...entry, archived: true }, offer })).toBe(
      "archived",
    );
    expect(catalogRows([entry], undefined, "", "hidden")).toHaveLength(0);
    expect(
      catalogRows([entry], [{ ...offer, enabled: false }], "", "hidden"),
    ).toHaveLength(1);
  });
});
