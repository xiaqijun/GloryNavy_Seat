import { expect, test } from "@playwright/test";

test("operations views retain task context and link to their approval queues", async ({
  page,
}) => {
  const corp = { id: "98530802", name: "Glory Navy" };
  const pilot = { id: "12345", name: "Review Pilot" };
  const now = new Date().toISOString();
  const fixtures: Record<string, unknown> = {
    modules: [
      "system",
      "identity",
      "eve",
      "access",
      "attendance",
      "wallet",
      "approval",
    ].map((id) => ({
      id,
      api_version: 1,
      version: "0.1.0",
    })),
    "identity/session": {
      authenticated: true,
      session: {
        user_id: "00000000-0000-4000-8000-000000000001",
        character: pilot,
        csrf_token: "fixture",
        expires_at: "2099-01-01T00:00:00Z",
      },
    },
    "access/me": {
      administrator: true,
      can_manage: true,
      site_roles: [],
      characters: [],
    },
    "attendance/context": { corporations: [corp], characters: [pilot] },
    "attendance/events": {
      events: [
        {
          id: "33",
          title: "Current fleet",
          corporation_id: corp.id,
          starts_at: now,
          participants: 3,
          state: "open",
          version: "1",
          can_manage: true,
        },
      ],
      next_cursor: "",
    },
    "attendance/pap": {
      points: 3,
      events: 1,
      participations: 3,
      rows: [],
      more: false,
    },
    "approval/items": {
      items: [],
      counts: { pending: 1, fulfillment: 2, exceptions: 0, information: 0 },
      next_cursor: "",
      unavailable: [],
    },
    "wallet/corporation-summary": {
      items: [
        {
          owner_id: corp.id,
          balance: "102000000",
          observed_at: now,
          income: "0",
          expense: "0",
        },
      ],
    },
    "wallet/corporation-finance-trend": { items: [] },
    "wallet/personal-corporation-income-trend": { items: [] },
    "wallet/personal-corporation-tax-ranking": {
      items: [{ nickname: "Tax Pilot", tax: "12000000" }],
    },
  };
  await page.route("**/api/v1/**", (route) => {
    const key = new URL(route.request().url()).pathname.replace(
      /^\/api\/v1\//,
      "",
    );
    return route.fulfill({ json: { data: fixtures[key] ?? {} } });
  });
  await page.goto("/operations");
  const nav = page.getByRole("navigation", { name: "运营视图" });
  await expect(nav.getByRole("link", { name: "运营概览" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("link", { name: /待发放 2/ })).toHaveAttribute(
    "href",
    "/approvals?view=fulfillment",
  );
  await expect(page.getByRole("link", { name: /Current fleet/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "财务情况" })).toHaveCount(0);

  await nav.getByRole("link", { name: "财务概览" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/view=finance/);
  await expect(page.getByText("Tax Pilot", { exact: true })).toBeVisible();
  await expect(page.getByText("102 M ISK", { exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "税收排行时间范围" }).click();
  await page.getByRole("option", { name: "自定义时间" }).click();
  await expect(page.getByLabel("开始日期", { exact: true })).toBeVisible();

  await nav.getByRole("link", { name: "集结与补损" }).click();
  await expect(
    page.getByRole("heading", { name: "集结情况 · PAP结算" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "补损资金" })).toHaveCount(0);
  await page.goBack();
  await expect(nav.getByRole("link", { name: "财务概览" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByLabel("开始日期", { exact: true })).toBeVisible();
  await expect(page.getByText("Tax Pilot", { exact: true })).toBeVisible();
  if (page.viewportSize()!.width < 600) {
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 800 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }

  fixtures["wallet/corporation-summary"] = {
    items: [
      {
        owner_id: corp.id,
        balance: null,
        observed_at: now,
        income: "0",
        expense: "0",
      },
    ],
  };
  await page.getByRole("button", { name: "刷新运营数据" }).click();
  await expect(page.locator(".operations-finance-total strong")).toHaveText(
    "—",
  );
});
