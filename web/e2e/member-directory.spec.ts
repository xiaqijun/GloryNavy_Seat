import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const uid = (n: number) =>
  "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const pilots = [
  {
    nickname: "北辰",
    main: "Horizon",
    count: 5,
    pap: 22,
    online: true,
    job: "补损专员",
  },
  {
    nickname: "远星",
    main: "Moonrise",
    count: 2,
    pap: 13,
    online: false,
    job: "FC",
  },
  { nickname: "千珏", main: "千珏", count: 5, pap: 18, online: true },
  {
    nickname: "海风",
    main: "海风",
    count: 3,
    pap: 4,
    online: false,
    job: "福利专员",
  },
  { nickname: "流萤", main: "萤火", count: 1, pap: 0, online: null },
  { nickname: "星河", main: "Polaris", count: 1, pap: null, online: false },
  { nickname: "云帆", main: "Voyager", count: 3, pap: 7, online: true },
].map((p, i) => ({
  ...p,
  user_id: uid(i + 1),
  character_id: String(1010 + i * 10),
  name: p.main,
  administrator: i === 2,
  character_count: p.count,
  roles: p.job
    ? [{ id: uid(100 + i), name: p.job, version: "1", grants: [] }]
    : [],
}));

async function directory(page: Page, withStats = true) {
  const requests: URL[] = [];
  const modules = [
    "system",
    "identity",
    "access",
    "eve",
    "wallet",
    "skills",
    "fittings",
  ];
  if (withStats) modules.push("attendance");
  const pilot = { id: "111", name: "QA Pilot" };
  const fixtures: Record<string, unknown> = {
    modules: modules.map((id) => ({ id, version: "0.1.0", api_version: 1 })),
    "identity/session": {
      authenticated: true,
      member_preview: true,
      session: {
        user_id: uid(99),
        character: pilot,
        csrf_token: "test-only",
        expires_at: "2099-01-01T00:00:00Z",
      },
    },
    "identity/characters": {
      characters: [{ ...pilot, status: "active", is_main: true }],
    },
    "access/me": {
      administrator: true,
      can_manage: true,
      site_roles: [],
      characters: [],
    },
    "attendance/context": {
      corporations: [{ id: "789", name: "荣耀海军" }],
      characters: [pilot],
    },
  };
  await page.route("https://images.evetech.net/**", (route) => route.abort());
  await page.route("**/api/v1/**", (route) => {
    const url = new URL(route.request().url()),
      path = url.pathname.slice("/api/v1/".length);
    requests.push(url);
    expect(route.request().method()).toBe("GET");
    const send = (data: unknown) => route.fulfill({ json: { data } });
    if (path === "access/members") {
      const q = url.searchParams.get("q"),
        after = url.searchParams.get("after");
      const items = q
        ? pilots.filter((p) => p.name.includes(q))
        : after
          ? pilots.slice(-1)
          : pilots.slice(0, -1);
      return send({ items, next: q || after ? "" : uid(6) });
    }
    if (path === "attendance/directory-stats") {
      const ids = url.searchParams.getAll("user_id");
      expect(ids.length).toBeGreaterThan(0);
      expect(ids.length).toBeLessThanOrEqual(25);
      return send({
        items: pilots
          .filter((p) => ids.includes(p.user_id))
          .map((p) => ({
            user_id: p.user_id,
            name: p.nickname,
            online: p.online,
            pap: p.pap,
          })),
      });
    }
    if (path.startsWith("access/members/") && path.endsWith("/data")) {
      const member = pilots.find((p) => path.includes(p.user_id))!;
      const characters = Array.from({ length: member.count }, (_, i) => ({
        id: String(Number(member.character_id) + i),
        name: i ? member.main + " " + (i + 1) : member.main,
        status: "active",
        is_main: !i,
      }));
      return send({
        user_id: member.user_id,
        characters,
        access: {
          administrator: member.administrator,
          site_roles: member.roles,
          characters: characters.map((c) => ({
            character_id: c.id,
            state: "ready",
            corporation: {
              id: "789",
              name: "荣耀海军",
              alliance_id: "0",
              ceo_id: "999",
            },
            roles: [],
            roles_at_hq: [],
            roles_at_base: [],
            roles_at_other: [],
            synced_at: "2026-09-14T00:00:00Z",
            valid_until: "2099-01-01T00:00:00Z",
          })),
        },
        community: null,
      });
    }
    if (path.includes("sync/characters/"))
      return send({ available: true, targets: [] });
    return send(fixtures[path] ?? {});
  });
  await page.goto("/member.html?lang=zh-CN#/members");
  return requests;
}

async function capture(page: Page, width: number) {
  const dir = process.env.SEAT_CAPTURE_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({
    path: join(dir, "members-" + width + ".png"),
    animations: "disabled",
    scale: "css",
  });
}

test("member title distinguishes loading and access failure from denial", async ({ page }) => {
  await directory(page);
  const title = page.locator(".mn-bar h1");
  await expect(title).toHaveText("成员");
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/v1/access/me", async route => {
    await pending;
    await route.fulfill({ status: 503, json: { error: { code: "unavailable" } } });
  });
  await page.reload();
  try {
    await expect(title).toHaveText("正在加载");
    await expect(page).toHaveTitle(/正在加载/);
  } finally {
    release();
  }
  await expect(title).toHaveText("读取失败");
  await expect(page).toHaveTitle(/读取失败/);
  await page.unroute("**/api/v1/access/me");
  await page.getByRole("button", { name: "重试", exact: true }).first().click();
  await expect(title).toHaveText("成员");
});

test("member directory keeps the selected account and handles filtering, search and cursors", async ({
  page,
  hasTouch,
}) => {
  const width = hasTouch ? 375 : 1920;
  await page.setViewportSize({ width, height: hasTouch ? 812 : 1080 });
  const requests = await directory(page);
  const root = page.locator(".co-members"),
    roster = root.locator(".co-directory"),
    profile = root.locator(".co-profile");
  const rows = roster.locator("[data-split-row]");
  const filter = (name: string) =>
    root.locator(".co-bar").getByRole("button", { name, exact: true });
  await expect(rows).toHaveCount(6);
  await expect(rows.first()).toContainText("北辰");
  await expect(root.locator(".mt-strip b")).toHaveText(["6", "2", "17", "57"]);
  if (!hasTouch) {
    await expect(
      profile.getByRole("group", { name: "成员角色" }).getByRole("button"),
    ).toHaveCount(5);
    await expect(root.locator(".roster-bands")).toContainText("10 及以上");
    await expect(roster.locator(".roster-pap").last()).toHaveText("—");
    await expect(roster.locator("tbody .roster-pap").nth(4)).toHaveText("0");
    await expect(roster.locator("footer")).toBeInViewport({ ratio: 0.98 });
  }
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await capture(page, width);
  const initial = page.viewportSize()!;
  for (const [w, h] of hasTouch
    ? [[320, 680]]
    : [
        [1536, 760],
        [2560, 1440],
        [3840, 2160],
      ]) {
    await page.setViewportSize({ width: w, height: h });
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    if (!hasTouch)
      await expect(roster.locator("footer")).toBeInViewport({ ratio: 0.98 });
  }
  await page.setViewportSize(initial);
  const height = (await roster.boundingBox())!.height;
  await rows.first().press("ArrowDown");
  await expect(rows.nth(1)).toBeFocused();
  await rows.nth(1).press("Enter");
  await expect(profile.getByRole("group", { name: "成员角色" })).toContainText(
    "Moonrise 2",
  );
  await profile.getByRole("button", { name: /Moonrise 2/ }).click();
  await expect(profile.getByRole("link", { name: "查看钱包" })).toHaveAttribute(
    "href",
    "#/wallet?member=" + uid(2) + "&owner=1021",
  );
  if (hasTouch) {
    await profile.getByRole("button", { name: "返回成员列表" }).click();
    await expect(rows.nth(1)).toBeFocused();
  }
  await filter("在线").click();
  await expect(rows).toHaveCount(2);
  if (!hasTouch)
    await expect
      .poll(async () => (await roster.boundingBox())?.height)
      .toBe(height);
  await filter("多角色").click();
  await expect(rows).toHaveCount(4);
  await filter("全部").click();
  await expect(filter("全部")).toHaveAttribute("aria-pressed", "true");
  await expect(rows).toHaveCount(6);
  await roster.locator('[data-grid-sort="pap"]').click();
  await expect(rows.nth(1)).toContainText("千珏");
  await roster.getByRole("button", { name: "下一页" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("云帆");
  expect(
    requests.some(
      (r) =>
        r.pathname.endsWith("directory-stats") &&
        r.searchParams.getAll("user_id").join() === uid(7),
    ),
  ).toBe(true);
  await roster.getByRole("button", { name: "上一页" }).click();
  await expect(rows).toHaveCount(6);
  const search = root.getByRole("textbox", { name: "搜索成员" });
  await search.fill("Moonrise");
  await filter("刷新").click();
  await expect(rows).toHaveCount(6);
  await search.press("Enter");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("远星");
  await search.fill("没有这个成员");
  await search.press("Enter");
  await expect(roster).toContainText("没有匹配的成员");
  if (!hasTouch)
    await expect
      .poll(async () => (await roster.boundingBox())?.height)
      .toBe(height);
  await roster.getByRole("button", { name: "重置筛选" }).click();
  await expect(rows).toHaveCount(6);
});

test("member directory retains administration when attendance is unavailable", async ({
  page,
}) => {
  const requests = await directory(page, false);
  const root = page.locator(".co-members");
  await expect(root.locator(".mt-strip b")).toHaveText(["6", "1", "17", "2"]);
  await expect(root.getByRole("button", { name: "清理规则" })).toBeVisible();
  await expect(
    root.getByRole("button", { name: "在线", exact: true }),
  ).toHaveCount(0);
  await root.getByRole("button", { name: "管理员", exact: true }).click();
  await expect(root.locator("[data-split-row]")).toHaveCount(1);
  expect(requests.some((r) => r.pathname.endsWith("directory-stats"))).toBe(
    false,
  );
});
