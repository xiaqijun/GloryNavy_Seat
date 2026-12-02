import { test, expect } from "@playwright/test";
import { english } from "../src/lib/locales/en";

test.use({ timezoneId: "Asia/Shanghai", reducedMotion: "reduce" });

for (const language of ["zh-CN", "en"]) {
  test(`workspace uses earnings without transfers and never falls back to gross cash flow (${language})`, async ({
    page,
  }, info) => {
    const tr = (s: string) => (language === "en" ? (english[s] ?? s) : s);
    await page.clock.setFixedTime(new Date("2026-10-16T00:00:00+08:00"));
    await page.addInitScript(
      (l) => localStorage.setItem("glorynavy.locale", l),
      language,
    );
    await page.route("https://images.evetech.net/**", (r) => r.abort());
    let mode = "complete";
    await page.route("**/api/v1/**", (r) => {
      const path = new URL(r.request().url()).pathname;
      let data: unknown = {};
      if (path.endsWith("/modules"))
        data = ["system", "identity", "eve", "access", "wallet"].map((id) => ({
          id,
          version: "0.1.0",
          api_version: 1,
        }));
      else if (path.endsWith("/identity/session"))
        data = {
          authenticated: true,
          session: {
            user_id: "owner",
            character: { id: "124", name: "Main Pilot" },
            main_character: { id: "124", name: "Main Pilot" },
            csrf_token: "csrf",
            expires_at: "2099-01-01T00:00:00Z",
          },
        };
      else if (path.endsWith("/access/me"))
        data = {
          administrator: false,
          can_manage: false,
          can_manage_sync: false,
          characters: [],
          site_roles: [],
        };
      else if (path.endsWith("/identity/characters"))
        data = {
          characters: [
            { id: "124", name: "Main Pilot", is_main: true, status: "active" },
            {
              id: "125",
              name: "Second Character With A Very Long Name",
              is_main: false,
              status: "active",
            },
          ],
        };
      else if (path.endsWith("/wallet/summary")) {
        const rows = [
          {
            owner_id: "124",
            balance: "1000.1",
            observed_at: "2026-10-15T00:00:00Z",
            income: "90000004500",
            expense: "80000000000",
            ...(mode !== "legacy"
              ? {
                  earned_income: mode === "zero" || mode === "negative" ? "0" : mode === "higher" ? "5400" : "4510.10",
                  spent_expense: "0",
                  corporation_tax_paid: mode === "zero" ? "0" : "99.75",
                  market_sale_proceeds: mode === "complete" ? "3400.20" : "0",
                  market_transaction_net: mode === "complete" ? "2000.20" : "0",
                }
              : { market_sale_proceeds: "999.99" }),
          },
          {
            owner_id: "125",
            balance: "0.2",
            observed_at: "2026-10-15T00:00:00Z",
            income: "80000000000",
            expense: "90000000150",
            ...(mode !== "legacy"
              ? {
                  earned_income: "0",
                  spent_expense: mode === "zero" ? "0" : mode === "higher" ? "180" : "160.40",
                  corporation_tax_paid: mode === "zero" ? "0" : "0.75",
                  market_sale_proceeds: mode === "zero" ? "0" : "-15.50",
                  market_transaction_net: mode === "zero" ? "0" : "-515.50",
                }
              : { market_sale_proceeds: "999.99" }),
          },
        ];
        data = { items: mode === "partial" ? rows.slice(0, 1) : rows };
      }
      return r.fulfill({ json: { data } });
    });
    await page.goto("/workspace");
    const net = page.locator(".desk-wallet-tally strong");
    const speeds = page.locator(".desk-wallet-speed strong");
    const tracks = page.locator(".desk-wallet-rate-track");
    const bars = tracks.locator(":scope > span");
    const axis = page.locator(".desk-wallet-rate-scale span");
    const fillWidths = () => bars.evaluateAll((items) => items.map((bar) => bar.getBoundingClientRect().width));
    const monthly = page.locator(".desk-wallet-monthly");
    const totals = monthly.locator("dd");
    await expect(net).toHaveText("4,349");
    await expect(monthly).toBeVisible();
    await expect(speeds).toHaveText(["300", "10"]);
    await expect(monthly.locator("dt")).toHaveText(
      ["收入", "支出", "已缴军团税", "市场交易"].map(tr),
    );
    await expect(totals).toHaveText(["4,510", "160", "100", "1,484"]);
    await expect(page.locator(".desk-isk strong")).toHaveText("1,000");
    await expect(page.locator(".desk-wallet-speed")).toContainText(
      tr("本月日均，不含转账"),
    );
    await expect(page.locator(".desk-review")).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    await page.screenshot({
      path: info.outputPath("filtered-income.png"),
      fullPage: true,
    });
    await expect(axis).toHaveText(["0", "500"]);
    const initialWidths = await fillWidths();
    const trackWidth = (await tracks.first().boundingBox())!.width;
    expect(initialWidths[0]).toBeCloseTo(trackWidth * 0.6, 0);
    mode = "higher";
    await page.reload();
    await expect(speeds).toHaveText(["360", "12"]);
    await expect(axis).toHaveText(["0", "500"]);
    const higherWidths = await fillWidths();
    const higherTrackWidth = (await tracks.first().boundingBox())!.width;
    expect(higherWidths[0]).toBeCloseTo(higherTrackWidth * 0.72, 0);
    expect(higherWidths[0]).toBeGreaterThan(initialWidths[0]);
    expect(higherWidths[1]).toBeGreaterThan(initialWidths[1]);

    mode = "zero";
    await page.reload();
    await expect(net).toHaveText("0");
    await expect(speeds).toHaveText(["0", "0"]);
    await expect(tracks).toHaveCount(2);
    expect(await fillWidths()).toEqual([0, 0]);
    await expect(totals).toHaveText(["0", "0", "0", "0"]);
    mode = "negative";
    await page.reload();
    await expect(net).toHaveText("-160");
    await expect(speeds).toHaveText(["0", "10"]);
    expect((await fillWidths())[0]).toBe(0);
    const expenseWidth = (await tracks.last().boundingBox())!.width;
    await expect(axis).toHaveText(["0", "10"]);
    expect((await fillWidths())[1]).toBeCloseTo(expenseWidth, 0);
    await expect(totals).toHaveText(["0", "160", "100", "-515"]);
    for (mode of ["legacy", "partial"]) {
      await page.reload();
      await expect(net).toHaveText("—");
      await expect(speeds).toHaveText(["—", "—"]);
      await expect(tracks).toHaveCount(0);
      await expect(axis).toHaveCount(0);
      await expect(totals).toHaveText(["—", "—", "—", "—"]);
    }
  });
}
