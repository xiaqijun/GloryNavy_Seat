import { expect, test, type Locator, type Page } from "@playwright/test";

// The browser is deliberately not in the time zone used for fuel deadlines.
test.use({ timezoneId: "UTC" });
const now = "2026-11-02T00:15:00Z";
const pilot = { id: "112", name: "QA Pilot" };
const corps = [{ id: "98530802", name: "荣耀海军" }, { id: "10", name: "晨星工业部" }];
const roleMenu = (page: Page) => page.getByRole("main").first();
const heading = (main: Locator, name: string) => main.getByRole("heading", { name, exact: true });
const button = (main: Locator, name: string) => main.getByRole("button", { name, exact: true });

function onlineReport(period: number, secondary: boolean) {
  const day = (ago: number) => new Date(Date.parse(now) - ago * 86400000).toISOString().slice(0, 10);
  // The public snapshot counts characters, while this denominator counts sampled accounts.
  const online = secondary ? 0 : period === 7 ? 37 : 64;
  const members = Array.from({ length: 74 }, (_, index) => ({
    user_id: "account-" + index, name: "Member " + index,
    seconds: index < online ? 3600 : 0, samples: (period - 1) * 24,
    characters: [{ id: String(5100 + index), name: "Pilot " + index, state: "offline", observed_at: now }],
  }));
  return {
    since: day(period - 1) + "T00:00:00+08:00", until: now, estimated: true,
    observed_characters: members.length, seconds: online * 3600, members, online_members: online,
    days: Array.from({ length: period }, (_, i) => ({
      date: day(period - i - 1), seconds: i ? online * 3600 / (period - 1) : 0,
      samples: i ? members.length * 24 : 0, online_members: i === 0 ? null : secondary ? 0 : 11 + (i % 7),
    })),
    weeks: period === 28 ? [31, 53, 40, 37].map((value, i) => ({
      date: day(27 - 7 * i), online_members: secondary ? 0 : value,
    })) : undefined,
  };
}

async function openOperations(page: Page, role: "admin" | "manager" | "member" = "admin") {
  const admin = role === "admin";
  const reads: URL[] = [];
  const modules = ["identity", "access", "system", "attendance", "eve", "approval"];
  if (admin) modules.push("wallet", "welfare", "structures");
  const event = {
    id: "33", corporation_id: corps[0].id, title: "跨月巡航", starts_at: "2026-10-31T09:00:00Z",
    solar_system: "Oijanen", doctrine: "重突编队", commander: "QA FC",
    state: "closed", version: "1", participants: 8, can_manage: true,
  };
  const site = {
    id: "11", kind: "upwell", corporation_id: corps[0].id, corporation_name: corps[0].name,
    type_id: "35832", type_name: "测试堡垒", name: "北辰一号", state: "shield_vulnerable",
    solar_system_id: "30000142", solar_system_name: "Jita", services: [{ name: "工业", state: "online" }],
    fuel_expires: "2026-11-03T18:45:00Z", observed_at: now, source_character_id: pilot.id,
  };
  const sites = [
    site,
    { ...site, id: "12", name: "QA-LongName".repeat(6), fuel_expires: undefined },
    { ...site, id: "13", corporation_id: corps[1].id, corporation_name: corps[1].name, name: "晨星二号" },
  ];
  const fixtures: Record<string, unknown> = {
    modules: modules.map(id => ({ id, version: "0.1.0", api_version: 1 })),
    "identity/session": {
      authenticated: true, member_preview: true,
      session: { user_id: role, character: pilot, csrf_token: "test", expires_at: "2099-01-01T00:00:00Z" },
    },
    "identity/characters": { characters: [{ ...pilot, status: "active", is_main: true }] },
    "access/me": { administrator: admin, can_manage: role !== "member", site_roles: [], characters: [] },
    "attendance/context": { corporations: admin ? corps : [corps[0]], characters: [pilot] },
    "attendance/pap": { points: 9, events: 1, participations: 9, rows: [], more: false },
    "attendance/alliance-pap/summary": {
      source: "alliance", month: "2026-11", target: 2, eligible_accounts: 5, achieved_accounts: 3,
      rate_bps: 6000, available: true, state: "ready", last_synced_at: now, version: "1",
    },
    "approval/context": { allowed: admin, sources: ["welfare"], corporations: corps, people: [], unavailable: [] },
    "approval/items": { items: [], counts: { pending: 8, fulfillment: 2, exceptions: 0, information: 1 }, next_cursor: "", unavailable: [] },
    "eve/public/corporation": {
      corporation_id: Number(corps[0].id), name: corps[0].name, ticker: "TEST",
      member_count: 152, date_founded: "2016-01-01T00:00:00Z", updated_at: now, stale: false,
    },
    "eve/public/activity": { corporation_id: Number(corps[0].id), combat: null, online: null },
    "welfare/context": { administrator: true, characters: [], corporations: corps.map(c => ({ ...c, can_manage: true, can_compensate: true })), policies: [] },
    "welfare/cases": { items: [], next_cursor: "" },
    "wallet/corporation-finance-trend": { items: [] },
    "wallet/personal-corporation-income-trend": { items: [] },
    "wallet/personal-corporation-tax-ranking": { items: [{ nickname: "Tax Pilot", tax: "12000000" }] },
  };
  await page.clock.setFixedTime(new Date(now));
  await page.route("https://images.evetech.net/**", r => r.abort());
  await page.route("**/api/v1/**", route => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1\//, "");
    const secondary = url.searchParams.get("corporation_id") === corps[1].id;
    expect(route.request().method()).toBe("GET");
    reads.push(url);
    let data: unknown = fixtures[path] ?? {};
    if (path === "attendance/events") {
      const id = url.searchParams.get("recent_corporation_id");
      data = {
        events: id === corps[0].id ? [event] : id ? [] : [
          { ...event, id: "35", title: "下月集结", starts_at: "2026-12-01T00:00:00Z" },
          { ...event, id: "34", title: "本月待集结", starts_at: "2026-11-29T00:00:00Z" },
          event,
        ], next_cursor: "",
      };
    } else if (path === "attendance/online") {
      data = onlineReport(Number(url.searchParams.get("days")), secondary);
    } else if (path === "structures/structures") {
      const corpID = url.searchParams.get("corporation_id");
      data = { items: sites.filter(s => !corpID || s.corporation_id === corpID) };
    } else if (path === "wallet/corporation-summary") {
      data = { items: [{ owner_id: url.searchParams.get("owner_id"), balance: "102000000", observed_at: now, income: "0", expense: "0" }] };
    }
    return route.fulfill({ json: { data } });
  });
  await page.goto("/member.html?lang=zh-CN#/operations");
  return reads;
}

test("operations switch periods and corporations without leaking the previous activity or report links", async ({ page, hasTouch }) => {
  const reads = await openOperations(page);
  const main = roleMenu(page);
  await expect(heading(main, "在线成员")).toBeVisible();
  await expect(main.getByRole("link", { name: /燃料告警\s*1\s*2 座建筑/ })).toHaveAttribute(
    "href", "#/structures?corporation_id=98530802&alerts=1",
  );
  await expect(main.getByRole("link", { name: /近 7 日在线成员.*37.*50%/ })).toBeVisible();
  await expect(main.getByRole("link", { name: /成员名册/ })).toHaveAttribute("href", /#\/members/);
  await expect(main.getByRole("link", { name: /跨月巡航/ })).toHaveAttribute("href", /#\/attendance\?view=events&event=33/);
  await expect(main.getByRole("link", { name: /本月待集结/ })).toHaveCount(0);
  const bars = main.getByRole("list", { name: "在线成员" });
  await expect(bars.getByRole("listitem")).toHaveCount(7);
  await expect(bars.getByRole("listitem").first()).toContainText("—");
  await expect(bars.getByText("17", { exact: true })).toBeVisible();
  await button(main, "近 4 周").click();
  await expect(bars.getByRole("listitem")).toHaveCount(4);
  await expect(bars.getByText("53", { exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: /近 7 日在线成员.*37/ })).toBeVisible();
  const weekReads = () => reads.filter(url => url.pathname.endsWith("/online") && url.searchParams.get("days") === "28").length;
  const requests = weekReads();
  expect(requests).toBeGreaterThan(0);
  await button(main, "刷新运营数据").click();
  await expect.poll(weekReads).toBeGreaterThan(requests);
  await button(main, "近 7 天").click();
  await expect(bars.getByText("17", { exact: true })).toBeVisible();
  await main.getByRole("combobox", { name: "选择军团" }).click();
  if (hasTouch) {
    const wheel = page.getByRole("spinbutton", { name: "选择军团" });
    await expect(wheel).toBeFocused();
    await wheel.press("ArrowDown");
    await expect(wheel).toHaveAttribute("aria-valuetext", corps[1].name);
    await button(page.getByRole("dialog"), "确定").tap();
  } else {
    await page.getByRole("option", { name: corps[1].name }).click();
  }
  await expect(main.getByText("晨星二号")).toBeVisible();
  await expect(main).not.toContainText("北辰一号");
  await expect(main).not.toContainText("跨月巡航");
  await expect(main.getByText("暂无活动记录")).toBeVisible();
  await expect(bars.getByText("0", { exact: true })).toHaveCount(6);
  await expect(main.getByRole("link", { name: /全部建筑/ })).toHaveAttribute("href", "#/structures?corporation_id=10");
  await expect(main.getByRole("link", { name: /燃料告警/ })).toHaveAttribute("href", "#/structures?corporation_id=10&alerts=1");
  await button(main, "运营报表").click();
  await expect(heading(main, "近 7 日在线时长趋势")).toBeVisible();
  await expect(main.getByRole("link", { name: /待发放 2/ })).toHaveAttribute("href", /#\/approvals\?view=fulfillment/);
  await expect(main.getByRole("link", { name: "查看补损" })).toHaveAttribute("href", /#\/welfare\?corp=10/);
  const wallets = main.getByRole("link", { name: "查看钱包" });
  await expect(wallets).toHaveCount(2);
  for (const link of await wallets.all()) await expect(link).toHaveAttribute("href", /#\/wallet\?owner=10/);
  await expect(main.getByText("Tax Pilot")).toBeVisible();
  await button(main, "运营概览").click();
  await main.getByRole("link", { name: /全部建筑/ }).click();
  await expect(page).toHaveURL(/#\/structures\?corporation_id=10/);
  await expect(main.getByText("晨星二号")).toBeVisible();
  await expect(main).not.toContainText("北辰一号");
});

test("operations recover weekly data without replacing the seven-day total or other panels", async ({ page }) => {
  await openOperations(page);
  const main = roleMenu(page);
  const bars = main.getByRole("list", { name: "在线成员" });
  await expect(bars.getByText("17", { exact: true })).toBeVisible();
  const weekly = (url: URL) => url.pathname.endsWith("/attendance/online") && url.searchParams.get("days") === "28";
  await page.route(weekly, route => route.fulfill({
    status: 503, json: { error: { code: "unavailable", message: "在线统计暂不可用" } },
  }));
  await button(main, "近 4 周").click();
  await expect(main.getByText("在线统计暂不可用")).toBeVisible();
  await expect(main.getByRole("link", { name: /近 7 日在线成员.*37/ })).toBeVisible();
  await expect(main.getByText("北辰一号")).toBeVisible();
  await page.unroute(weekly);
  await button(main, "重试").click();
  await expect(bars.getByText("53", { exact: true })).toBeVisible();
  await expect(main.getByText("在线统计暂不可用")).toHaveCount(0);
});

test("operations hide ungranted features and never load disabled modules", async ({ page }) => {
  const reads = await openOperations(page, "manager");
  const main = roleMenu(page);
  await expect(main.getByRole("link", { name: /跨月巡航/ })).toBeVisible();
  await expect(main.getByText(/燃料告警|建筑值守|成员名册/)).toHaveCount(0);
  await button(main, "运营报表").click();
  await expect(heading(main, "集结情况 · PAP结算")).toBeVisible();
  await expect(heading(main, "全部可见待办")).toHaveCount(0);
  await expect(heading(main, "财务情况")).toHaveCount(0);
  expect(reads.some(url => /\/(structures\/|wallet\/|approval\/items)/.test(url.pathname))).toBe(false);
});

test("operations deny direct navigation to ordinary members", async ({ page }) => {
  const reads = await openOperations(page, "member");
  await expect(page.getByText("当前身份无权查看该页面")).toBeVisible();
  expect(reads.some(url => /\/(attendance|structures)\//.test(url.pathname))).toBe(false);
});

test("operations fit standard viewports and retain the Beijing fuel deadline", async ({ page, hasTouch }) => {
  await openOperations(page);
  const main = roleMenu(page);
  await expect(main.getByText("北辰一号", { exact: true })).toBeVisible();
  const watch = heading(main, "建筑值守");
  const sizes = hasTouch ? [[375, 812], [320, 720]] : [[1536, 760], [1920, 1080], [2560, 1440], [3840, 2160]];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await expect(watch).toBeVisible();
    await expect.poll(() => main.evaluate(root => {
      const nodes = [root, ...root.querySelectorAll("*")].filter(el =>
        el.clientWidth && /(auto|scroll)/.test(getComputedStyle(el).overflowX),
      );
      return Math.max(document.documentElement.scrollWidth - innerWidth, ...nodes.map(el => el.scrollWidth - el.clientWidth));
    }), { message: `No horizontal page or panel scroll at ${width}` }).toBeLessThanOrEqual(1);
    if (!hasTouch) await expect(watch).toBeInViewport();
    if (width === 1920) {
      const table = main.getByRole("table", { name: "建筑值守" });
      await expect(table.getByRole("columnheader", { name: "剩余燃料" })).toBeVisible();
      const row = table.getByRole("row", { name: /北辰一号/ });
      await expect(row.getByRole("cell", { name: /02:45/ })).toBeVisible();
      await expect(row.getByRole("cell", { name: "42 小时" })).toBeVisible();
      const tile = await main.locator(".mt-watch").boundingBox();
      expect(Math.abs(tile!.y - 696)).toBeLessThanOrEqual(2);
      expect(Math.abs(tile!.height - 360)).toBeLessThanOrEqual(2);
    }
    if (width === 3840) {
      await expect(main.getByText("重突编队")).toBeVisible();
      await expect(main.getByText("QA FC")).toBeVisible();
      await expect(main.getByRole("row", { name: /北辰一号/ }).getByRole("cell", { name: "工业" })).toBeVisible();
      const chart = await main.locator(".ops-online").boundingBox();
      const events = await main.locator(".ops-recent").boundingBox();
      expect(chart!.width / (chart!.width + events!.width)).toBeCloseTo(0.435, 2);
    }
  }
});
