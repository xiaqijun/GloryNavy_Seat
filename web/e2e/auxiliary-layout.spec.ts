import { expect, test, type Page } from "@playwright/test";
import { assertLayout, stateLayouts } from "./state-layout";

async function setup(page: Page, authenticated = true) {
  await page.route("https://images.evetech.net/**", (r) => r.abort());
  await page.route("**/api/v1/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    const fixtures: Record<string, unknown> = {
      modules: [
        "system",
        "identity",
        "eve",
        "access",
        "community",
        "market",
      ].map((id) => ({ id, version: "0.1.0", api_version: 1 })),
      "identity/session": {
        authenticated,
        session: authenticated
          ? {
              user_id: "layout-user",
              character: { id: "123", name: "Layout pilot" },
              csrf_token: "test",
              expires_at: "2099-01-01T00:00:00Z",
            }
          : null,
      },
      "identity/characters": {
        characters: [
          { id: "123", name: "Layout pilot", is_main: true, status: "active" },
        ],
      },
      "access/me": {
        administrator: true,
        can_manage: true,
        can_manage_sync: true,
        site_roles: [],
        characters: [],
      },
      "system/status": {
        name: "GloryNavy",
        version: "test",
        environment: "tranquility",
        database: "ready",
        schema_version: 37,
      },
      "eve/status": { configured: true, corporation_roles: true },
      "community/profile": {
        complete: true,
        version: "1",
        qq: { value: "123456", version: "1", confirmation: "pending" },
        kook: { value: "Layout pilot", version: "1", confirmation: "pending" },
      },
      "market/settings": {
        administrator: true,
        settings: { ratio_bps: 10000, version: 1 },
      },
      "eve/sync/characters/123": { resources: [] },
    };
    return r.fulfill({
      json: { data: fixtures[path.replace("/api/v1/", "")] ?? {} },
    });
  });
}

test("public home renders without a private module catalog or system status", async ({ page }) => {
  const reads: string[] = [];
  await setup(page, false);
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path === "/api/v1/modules" || path === "/api/v1/system/status")
      reads.push(path);
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", "true");
  expect(reads).toEqual([]);
});

test("legacy login returns signed-in members to the public entry without unrelated parameters", async ({ page }) => {
  await setup(page);
  await page.goto("/login?source=test");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "进入工作台" })).toBeVisible();
});

test("anonymous redirect keeps language without copying member filters", async ({ page }) => {
  await setup(page, false);
  await page.goto("/contracts?kind=character&owner=123&lang=en");
  await expect(page).toHaveURL(/\/\?lang=en$/);
  await expect(page.getByRole("button", { name: "Sign in with EVE Online" })).toBeVisible();
});

test("member session failure can be retried on the same deep link", async ({ page }) => {
  await setup(page);
  let unavailable = true;
  let catalogReads = 0;
  await page.route("**/api/v1/modules", (route) => {
    catalogReads++;
    return route.fallback();
  });
  await page.route("**/api/v1/identity/session", (route) =>
    unavailable
      ? route.fulfill({ status: 503, json: { error: { message: "X".repeat(200) } } })
      : route.fallback(),
  );
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/account?tab=characters");
  await expect(page.getByRole("alert")).toBeVisible();
  expect(catalogReads).toBe(0);
  const retry = page.getByRole("button", { name: "重试登录状态" });
  await expect(retry).toBeVisible();
  await assertLayout(page);
  await retry.press("Enter");
  await expect(page.getByRole("status")).toHaveText("正在检查登录状态");
  await expect(retry).toBeFocused();
  expect(catalogReads).toBe(0);
  unavailable = false;
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "我的角色" })).toBeVisible();
  await expect(page).toHaveURL(/\/account\?tab=characters$/);
  expect(catalogReads).toBeGreaterThan(0);
});

for (const [name, path, endpoint] of [
  ["system", "/system", "system/status"],
  ["market", "/appraisal", "market/settings"],
  ["account", "/account", "identity/characters"],
])
  stateLayouts({
    name,
    setup,
    path,
    endpoint: `**/api/v1/${endpoint}`,
    errorText:
      name === "account"
        ? /角色信息读取失败|Unable to load character|Failed to load character/
        : undefined,
  });

for (const locale of ["zh-CN", "en"])
  test(`public login layout ${locale}: compatibility redirect`, async ({
    page,
  }, info) => {
    await setup(page, false);
    await page.addInitScript(
      (locale) => localStorage.setItem("glorynavy.locale", locale),
      locale,
    );
    await page.route("**/api/v1/identity/session", (r) =>
      r.fulfill({ json: { data: { authenticated: false, session: null } } }),
    );
    await page.goto("/login?error=cancelled");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    for (const width of [1440, 375, 320]) {
      await page.setViewportSize({ width, height: 568 });
      await assertLayout(page);
    }
    await expect(
      page.getByRole("button", {
        name: /使用 EVE Online 登录|Sign in with EVE Online/,
      }),
    ).toHaveCount(1);
    await page.screenshot({
      path: info.outputPath("login-320.png"),
      fullPage: true,
    });
  });

for (const locale of ["zh-CN", "en"])
  test(`public login keeps a visible compact label without external images ${locale}`, async ({
    page,
  }, info) => {
    await setup(page, false);
    await page.addInitScript(
      (locale) => localStorage.setItem("glorynavy.locale", locale),
      locale,
    );
    await page.route("https://web.ccpgamescdn.com/**", (route) => route.abort());
    await page.setViewportSize({ width: 320, height: 568 });
    await page.route("**/api/v1/identity/session", (r) =>
      r.fulfill({ json: { data: { authenticated: false, session: null } } }),
    );
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    const button = page.getByRole("button", {
      name: locale === "en" ? "Sign in with EVE Online" : "使用 EVE Online 登录",
      exact: true,
    });
    const label = locale === "en" ? "EVE sign-in" : "EVE 登录";
    await expect(button.getByText(label, { exact: true })).toBeVisible();
    await expect(button).toBeEnabled();
    await expect(button.locator("img")).toHaveCount(0);
    await assertLayout(page);
    await page.screenshot({ path: info.outputPath("login-compact-320.png") });
  });
