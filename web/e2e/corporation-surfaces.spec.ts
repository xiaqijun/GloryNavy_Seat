import { expect, test, type Page } from "@playwright/test";

const observed = "2026-11-01T12:00:00Z";
const character = { id: "12345", name: "Review Pilot" };

async function openModule(page: Page, module: string, fixtures: Record<string, unknown>) {
  const data: Record<string, unknown> = {
    modules: ["system", "identity", "eve", "access", module].map((id) => ({
      id, api_version: 1, version: "0.1.0",
    })),
    "identity/session": { authenticated: true, session: {
      user_id: "00000000-0000-4000-8000-000000000001", character,
      csrf_token: "fixture", expires_at: "2099-01-01T00:00:00Z",
    } },
    "access/me": { administrator: true, can_manage: true, site_roles: [], characters: [] },
    ...fixtures,
  };
  await page.route("https://images.evetech.net/**", (route) => route.abort());
  await page.route("**/api/v1/**", (route) => {
    const key = new URL(route.request().url()).pathname.replace(/^\/api\/v1\//, "");
    return route.fulfill({ json: { data: data[key] ?? {} } });
  });
  await page.goto("/" + module);
}

async function expectContained(page: Page) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize()!.width);
}

test("structure cards keep the name, location and expandable services together", async ({ page }) => {
  await openModule(page, "structures", {
    "structures/structures": { items: [{
      id: "10552", name: "Northstar Keepstar", corporation_id: "98530802",
      corporation_name: "Review Corporation", kind: "upwell", type_id: "35834",
      type_name: "Keepstar", solar_system_id: "30000142", solar_system_name: "Jita",
      state: "online", observed_at: observed, source_character_id: character.id,
      services: [{ name: "Market Hub", state: "online" }],
    }] },
  });
  const toolbar = page.locator(".structures-toolbar");
  await expect(toolbar.getByRole("combobox", { name: "建筑分类" })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "刷新" })).toBeEnabled();
  const card = page.getByRole("article").filter({ hasText: "Northstar Keepstar" });
  await expect(card.getByText("Jita", { exact: true })).toBeVisible();
  await card.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(card.getByText(/Market Hub/)).toBeVisible();
  await expectContained(page);
});

test("sentry balance and pricing sheet remain readable during keyboard dismissal", async ({ page }) => {
  await openModule(page, "sentry", {
    "sentry/keys": { items: [{
      id: "1", name: "Review", prefix: "fixture", permissions: ["monitor"], status: "active",
      version: 1, created_at: observed, updated_at: observed,
    }] },
    "sentry/connection": { origin: "https://example.invalid", revision: 1, token_configured: true },
    "sentry/alert-usage": {
      available_minor: 1234567, alert_reserved_minor: 50, alert_settled_minor: 100,
      alert_released_minor: 0, alert_refunded_minor: 0, monitor_reward_minor: 300, as_of: observed,
    },
    "sentry/time-pricing": {
      alert_hourly_price_minor: 50, monitor_hourly_reward_minor: 20,
      charging_enabled: true, can_edit: true, version: 1,
    },
    "sentry/alert-consumptions": { items: [], next_cursor: "", as_of: observed },
    "sentry/monitor-rewards": { items: [], total_minor: 0, total_count: 0, as_of: observed },
  });
  await expect(page.getByText("12,345.67 币", { exact: true })).toBeVisible();
  const pricing = page.getByRole("button", { name: /配置收费/ });
  await pricing.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "预警收费配置" });
  await expect(sheet.getByRole("spinbutton").first()).toBeFocused();
  await expectContained(page);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(pricing).toBeVisible();
});

test("copy feedback identifies the selected sentry key", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {} } }));
  const keys = ["North", "South"].map((name, index) => ({
    id: String(index + 1), name, prefix: name, permissions: ["monitor"], status: "active",
    version: 1, created_at: observed, updated_at: observed, secret: "fixture-" + name,
  }));
  await openModule(page, "sentry", {
    "sentry/keys": { items: keys },
    "sentry/alert-usage": { available_minor: 0, alert_reserved_minor: 0, alert_settled_minor: 0, alert_released_minor: 0, alert_refunded_minor: 0, monitor_reward_minor: 0, as_of: observed },
    "sentry/alert-consumptions": { items: [], next_cursor: "", as_of: observed },
    "sentry/monitor-rewards": { items: [], total_minor: 0, total_count: 0, as_of: observed },
    "sentry/time-pricing": { can_edit: false, charging_enabled: false },
  });
  const north = page.getByRole("group", { name: "North", exact: true });
  const south = page.getByRole("group", { name: "South", exact: true });
  await south.getByRole("button", { name: "复制密钥" }).click();
  await expect(south.getByRole("button", { name: "复制密钥" })).toHaveText("已复制");
  await expect(north.getByRole("button", { name: "复制密钥" })).toHaveText("复制密钥");
  await expectContained(page);
});
