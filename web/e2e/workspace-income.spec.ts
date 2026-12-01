import { test, expect } from "@playwright/test";
import { english } from "../src/lib/locales/en";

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
                  earned_income: mode === "zero" || mode === "negative" ? "0" : "4510.10",
                  spent_expense: "0",
                  corporation_tax_paid: mode === "zero" ? "0" : "99.75",
                  market_sale_proceeds: mode === "complete" ? "3400.20" : "0",
                }
              : {}),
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
                  spent_expense: mode === "zero" ? "0" : "160.40",
                  corporation_tax_paid: mode === "zero" ? "0" : "0.75",
                  market_sale_proceeds: mode === "zero" ? "0" : "-15.50",
                }
              : {}),
          },
        ];
        data = { items: mode === "partial" ? rows.slice(0, 1) : rows };
      }
      return r.fulfill({ json: { data } });
    });
    await page.goto("/workspace");
    const speeds = page.locator(".desk-wallet-speed strong");
    const monthly = page.locator(".desk-wallet-monthly");
    const totals = monthly.locator("dd");
    await expect(speeds).toHaveText(["300", "10"]);
    await expect(monthly.locator("dt")).toHaveText(
      ["本月收入", "本月支出", "本月净收支", "本月已缴军团税", "本月卖货到手"].map(tr),
    );
    await expect(totals).toHaveText(["4,510", "160", "4,349", "100", "3,384"]);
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
    mode = "zero";
    await page.reload();
    await expect(speeds).toHaveText(["0", "0"]);
    await expect(totals).toHaveText(["0", "0", "0", "0", "0"]);
    mode = "negative";
    await page.reload();
    await expect(totals).toHaveText(["0", "160", "-160", "100", "-15"]);
    for (mode of ["legacy", "partial"]) {
      await page.reload();
      await expect(speeds).toHaveText(["—", "—"]);
      await expect(totals).toHaveText(["—", "—", "—", "—", "—"]);
    }
  });
}
