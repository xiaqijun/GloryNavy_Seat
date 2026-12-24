import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

test.use({ timezoneId: "UTC" });
const now = "2026-11-02T00:15:00Z";
const after = (hours: number) => new Date(Date.parse(now) + hours * 3600000).toISOString();
const pilot = { id: "112", name: "QA Pilot" };
const fort = {
  id: "11", corporation_id: "98530802", corporation_name: "荣耀海军",
  kind: "upwell", name: "北境中转站", type_id: "35832", type_name: "铁壁",
  solar_system_id: "30000142", solar_system_name: "Jita", state: "shield_vulnerable",
  services: [{ name: "克隆中心", state: "online" }, { name: "市场", state: "offline" }],
  fuel_expires: after(13), observed_at: now, source_character_id: pilot.id,
};
const structures = [
  fort,
  { ...fort, id: "12", name: "工业中心", solar_system_name: "Oijanen", type_id: "35835",
    type_name: "阿塔诺", state: "armor_reinforce", fuel_expires: after(56) },
  { ...fort, id: "13", name: "晨星枢纽", solar_system_name: "Hakonen", fuel_expires: after(420) },
  { ...fort, id: "14", name: "前哨控制塔", kind: "pos", type_id: "16213", type_name: "控制塔",
    state: "online", fuel_expires: after(141), services: [], fuel: [{ type_id: "140", name: "氮同位素", quantity: 3800 }] },
  { ...fort, id: "15", name: "远星物流", state: "unanchoring", fuel_expires: after(243), unanchors_at: after(116) },
  { ...fort, id: "16", name: "北辰一号", solar_system_name: "Oijanen", fuel_expires: after(800) },
  { ...fort, id: "17", name: "曙光空间站", solar_system_name: "Uemon", fuel_expires: after(600) },
  { ...fort, id: "18", name: "边境研究所", solar_system_name: "Uemon", fuel_expires: undefined },
  { ...fort, id: "19", name: "晨星二号", corporation_id: "10", corporation_name: "晨星工业部", fuel_expires: after(-2) },
];

async function openStructures(page: Page, params = "", items = structures) {
  const data: Record<string, unknown> = {
    modules: ["identity", "access", "system", "structures"].map(id => ({ id, version: "0.1.0", api_version: 1 })),
    "identity/session": {
      authenticated: true, member_preview: true,
      session: { user_id: "admin", character: pilot, csrf_token: "test", expires_at: "2099-01-01T00:00:00Z" },
    },
    "identity/characters": { characters: [{ ...pilot, status: "active", is_main: true }] },
    "access/me": { administrator: true, can_manage: true, site_roles: [], characters: [] },
    "structures/structures": { items },
  };
  await page.clock.setFixedTime(new Date(now));
  await page.route("https://images.evetech.net/**", route => route.abort());
  await page.route("**/api/v1/**", route => {
    expect(route.request().method()).toBe("GET");
    const key = new URL(route.request().url()).pathname.slice("/api/v1/".length);
    return route.fulfill({ json: { data: data[key] ?? {} } });
  });
  await page.goto("/member.html?lang=zh-CN#/structures" + params);
  const main = page.locator(".co-structures");
  await expect(main).toBeVisible();
  return main;
}

test("structure IDs distinguish missing names and are searchable with or without #", async ({ page, hasTouch }) => {
  if (hasTouch) await page.setViewportSize({ width: 320, height: 720 });
  const main = await openStructures(page, "", [
    { ...fort, id: "1000000000001", name: "" },
    { ...fort, id: "1000000000002", name: "   " },
    { ...fort, id: "1000000000003", name: "北辰一号" },
  ]);
  const cards = main.getByRole("article");
  await expect(cards).toHaveCount(3);
  await expect(main.getByRole("heading", { name: "#1000000000001" })).toBeVisible();
  await expect(main.getByRole("heading", { name: "#1000000000002" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const search = main.getByRole("textbox", { name: "搜索建筑、星系或类型" });
  await search.fill("#1000000000002");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("#1000000000002");
  await search.fill("1000000000003");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("北辰一号");
});

test("structures keep the incoming corporation and alert scope, search localized states and expose real details", async ({ page }) => {
  const main = await openStructures(page, "?corporation_id=98530802&alerts=1");
  const cards = main.getByRole("article");
  const alerts = main.getByRole("button", { name: /只看告警/ });
  const search = main.getByRole("textbox", { name: "搜索建筑、星系或类型" });
  await expect(alerts).toHaveAttribute("aria-pressed", "true");
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText("北境中转站");
  await expect(cards.first()).toContainText("21:15");
  await expect(cards.first()).toContainText("剩余 13 小时");
  await expect(cards.first()).toContainText("24 小时内");
  await expect(cards.last()).toContainText("72 小时内");
  const initial = await cards.first().boundingBox();
  await search.fill("OIJANEN 装甲增强");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("工业中心");
  expect((await cards.first().boundingBox())!.width).toBeCloseTo(initial!.width, 0);
  await cards.getByText(/建筑服务/).click();
  await expect(cards.getByText("克隆中心")).toBeVisible();
  await expect(cards.getByText("离线")).toBeVisible();
  await search.fill("");
  await alerts.click();
  await expect(cards).toHaveCount(8);
  await expect(main).not.toContainText("晨星二号");
  await expect(cards.last()).toContainText("余量未知");
  await expect(cards.last().locator(".mt-fuel")).toHaveCount(0);
  await expect(cards.filter({ hasText: "远星物流" })).toContainText("拆除时间");
  await search.fill("控制塔");
  await cards.getByText("燃料仓").click();
  await expect(cards.getByText("氮同位素")).toBeVisible();
  await search.fill("无匹配建筑");
  await main.getByRole("button", { name: "重置筛选" }).click();
  await expect(cards).toHaveCount(9);
  await expect(cards.filter({ hasText: "晨星二号" })).toContainText("已耗尽");
});

test("structures reset an invalid scope without expanding beyond the returned corporation", async ({ page }) => {
  const main = await openStructures(page, "?corp=999", [fort]);
  await expect(main).toContainText("当前筛选已不可用");
  await main.getByRole("button", { name: "重置筛选" }).click();
  await expect(main.getByRole("article")).toHaveCount(1);
  await expect(main.getByRole("combobox", { name: "军团", exact: true })).toHaveCount(0);
  await expect(main.getByRole("combobox", { name: "建筑类型" })).toBeVisible();
});

test("structure grid retains its columns and fits phone, laptop and wide desktop widths", async ({ page, hasTouch }) => {
  const main = await openStructures(page);
  const sizes = hasTouch ? [[375, 812], [320, 720]] : [[1536, 760], [1920, 1080], [2560, 1440], [3840, 2160]];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => main.evaluate(root => {
      const rows = [root, ...root.querySelectorAll(".co-building, .co-structure-tools, .co-structure-filters, .co-group")];
      return Math.max(document.documentElement.scrollWidth - innerWidth, ...rows.map(row => row.scrollWidth - row.clientWidth));
    }), { message: "Overflow at " + width }).toBeLessThanOrEqual(1);
    const columns = await main.locator(".co-buildings").first().evaluate(grid => getComputedStyle(grid).gridTemplateColumns.split(" ").length);
    if (hasTouch) expect(columns).toBe(1);
    if (width === 1920) expect(columns).toBe(4);
    if (width === 3840) expect(columns).toBeGreaterThanOrEqual(6);
    if (process.env.SEAT_CAPTURE_DIR && [375, 1920].includes(width)) {
      await page.screenshot({ path: join(process.env.SEAT_CAPTURE_DIR, "structures-" + width + ".png"), animations: "disabled", scale: "css" });
    }
  }
});
