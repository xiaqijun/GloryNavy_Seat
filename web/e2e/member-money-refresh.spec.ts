import { expect, test, type Page } from "@playwright/test";

test.use({ timezoneId: "UTC", reducedMotion: "reduce" });

const pilot = { id: "111", name: "QA Pilot" };
const today = "2026-10-15";
const now = today + "T12:00:00Z";

async function member(page: Page, feature: string) {
  await page.addInitScript(() => localStorage.setItem("glorynavy.locale", "zh-CN"));
  await page.route("https://images.evetech.net/**", (r) => r.abort());
  const fixtures: Record<string, unknown> = {
    modules: ["system", "identity", "access", "eve", feature].map((id) => ({
      id, version: "0.1.0", api_version: 1,
    })),
    "identity/session": {
      authenticated: true, member_preview: true,
      session: { user_id: "pilot", character: pilot, csrf_token: "test", expires_at: "2099-01-01T00:00:00Z" },
    },
    "identity/characters": { characters: [{ ...pilot, is_main: true, status: "active" }] },
    "access/me": { administrator: false, can_manage: false, can_manage_sync: false, site_roles: [], characters: [] },
  };
  await page.route("**/api/v1/**", (r) => {
    const path = new URL(r.request().url()).pathname.slice("/api/v1/".length);
    return r.fulfill({ json: { data: fixtures[path] ?? {} } });
  });
}

test("workspace refreshes the current ledger with the summary but leaves historical ranges alone", async ({ page }) => {
  await member(page, "wallet");
  await page.clock.install({ time: new Date(now) });
  let balance = "1500";
  let journalReads = 0;
  let balanceReads = 0;
  await page.route("**/api/v1/wallet/**", (r) => {
    if (r.request().method() !== "GET") return r.fallback();
    const { pathname, searchParams } = new URL(r.request().url());
    let data: unknown;
    if (pathname === "/api/v1/wallet/context") {
      data = { owners: [{ ...pilot, kind: "character", journal: true, transactions: true, divisions: [0] }] };
    } else if (pathname === "/api/v1/wallet/summary") {
      data = { items: [{ owner_id: pilot.id, balance, observed_at: now, income: "0", expense: "0" }] };
    } else if (pathname === "/api/v1/wallet/records") {
      if (searchParams.get("part") === "journal") journalReads++;
      else if (searchParams.get("part") === "balance") balanceReads++;
      else return r.fallback();
      const date = (searchParams.get("from") ?? now).slice(0, 10) + "T01:00:00Z";
      const row = { id: "1", division: 0, observed_at: now, balance, date, amount: "1", ref_type: "bounty_prizes" };
      data = { items: [row], names: {}, next_cursor: "" };
    } else return r.fallback();
    return r.fulfill({ json: { data } });
  });
  const summary = page.locator(".lm-pocket-summary strong");
  const trend = page.locator(".lm-balance-plot");
  await page.goto("/member.html#/workspace?from=2026-10-14&until=" + today);
  await expect(summary).toContainText("1,500");
  await expect(trend).toHaveAttribute("aria-valuetext", /1,500 ISK/);
  await expect.poll(() => balanceReads).toBeGreaterThan(0);
  const initial = [journalReads, balanceReads];
  balance = "2500";
  await page.clock.fastForward(61_000);
  await expect(summary).toContainText("2,500");
  await expect(trend).toHaveAttribute("aria-valuetext", /2,500 ISK/);
  await expect.poll(() => journalReads).toBeGreaterThan(initial[0]);
  await expect.poll(() => balanceReads).toBeGreaterThan(initial[1]);

  const currentReads = journalReads;
  await page.goto("/member.html#/workspace?from=2026-10-12&until=2026-10-13");
  await expect.poll(() => journalReads).toBeGreaterThan(currentReads);
  await expect(trend).toHaveAttribute("aria-valuetext", /2026-10-13/);
  const historicalReads = { journalReads, balanceReads };
  balance = "3500";
  await page.clock.fastForward(61_000);
  await expect(summary).toContainText("3,500");
  await expect(trend).toHaveAttribute("aria-valuetext", /2,500 ISK/);
  expect({ journalReads, balanceReads }).toEqual(historicalReads);
});

test("exchange refresh follows the visible coin history cursor", async ({ page }) => {
  await member(page, "exchange");
  let revision = 1;
  const cursors: string[] = [];
  await page.route("**/api/v1/exchange/**", (r) => {
    if (r.request().method() !== "GET") return r.fallback();
    const { pathname, searchParams } = new URL(r.request().url());
    if (pathname === "/api/v1/exchange/wallet") {
      const cursor = searchParams.get("before") ?? "";
      cursors.push(cursor);
      const entry = {
        id: cursor ? "2" : "3", kind: "source", reference: "pap:1/111", delta_minor: 100,
        reason: (cursor ? "旧页" : "新页") + revision, created_at: now,
      };
      return r.fulfill({ json: { data: { items: [entry], next_cursor: cursor ? "" : "3" } } });
    }
    if (pathname !== "/api/v1/exchange/rewards" || searchParams.get("scope") !== "listed") return r.fallback();
    const data = {
      admin: false, version: "1", isk_per_coin: 100, next_cursor: "", rewards: [],
      earned_minor: revision * 100 + 700, reserved_minor: 300, spent_minor: 400, available_minor: revision * 100,
    };
    return r.fulfill({ json: { data } });
  });
  await page.goto("/member.html#/exchange?view=wallet");
  const panel = page.locator(".op-exchange");
  const balances = panel.locator(".op-balance > div");
  const available = balances.filter({ hasText: "可用果壳币" }).locator("b");
  const earned = balances.filter({ hasText: "累计收入" }).locator("b");
  await expect(available).toHaveText("1");
  await expect(earned).toHaveText("8");
  await expect(panel).toContainText("新页1");
  await panel.getByRole("button", { name: "更早流水" }).click();
  await expect(panel).toContainText("旧页1");
  const refresh = panel.getByRole("button", { name: "刷新", exact: true });
  await expect(refresh).toBeEnabled();
  cursors.length = 0;
  revision++;
  await refresh.click();
  await expect(available).toHaveText("2");
  await expect(earned).toHaveText("9");
  await expect(panel).toContainText("旧页2");
  expect(cursors).toEqual(["3"]);
});

test("lending from the dashboard opens the saved request across navigation and reload", async ({ page }) => {
  await member(page, "loan");
  let submissions = 0;
  const contribution = {
    id: "1", pool_id: "1", account_id: "pilot", lender_kind: "personal", source_character_id: pilot.id,
    source_character_name: pilot.name, amount_minor: 100000, state: "pending", version: 1, created_at: now, updated_at: now,
  };
  await page.route("**/api/v1/loan/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    let data: unknown = { items: [] };
    if (path.endsWith("/context")) {
      data = {
        administrator: false, pools: [{ id: "1", is_shared: true, name: "QA", state: "open", version: 1, config: {} }],
        credit: { score: 80, total_limit_minor: 100000000, state: "active" }, pool_summary: {},
      };
    } else if (path.endsWith("/requests")) {
      data = {
        cases: [], contributions: submissions ? [contribution] : [], guarantees: [],
        next_before: "", available_credit_minor: 100000000, lender_corporations: [],
      };
    } else if (path.endsWith("/contributions") && r.request().method() === "POST") {
      submissions++;
      expect(r.request().headers()["x-csrf-token"]).toBe("test");
      expect(r.request().postDataJSON()).toMatchObject({
        lender_kind: "personal", source_character_id: 111, corporation_id: 0, amount_minor: 100000,
      });
      data = contribution;
    } else if (path.endsWith("/contributions") && submissions) {
      data = { items: [contribution] };
    }
    return r.fulfill({ json: { data } });
  });
  await page.goto("/member.html#/loans?keep=1");
  await page.getByRole("button", { name: "出借资金", exact: true }).click();
  await expect(page).toHaveURL(/#\/requests\?new=contribution$/);
  const dialog = page.getByRole("dialog", { name: "出借资金", exact: true });
  await dialog.getByLabel("出借金额（ISK）").fill("1000");
  await dialog.getByRole("button", { name: "提交出借" }).click();
  await expect(page).toHaveURL(/#\/requests\?detail=contribution-1$/);
  const detail = page.getByRole("dialog", { name: "出借资金 #1" });
  await expect(detail).toContainText("待入金核验");
  await expect(detail).toContainText(pilot.name);
  await expect(detail).toContainText("1,000 ISK");
  await page.reload();
  await expect(detail).toContainText("待入金核验");
  await page.goBack();
  await expect(page).toHaveURL(/#\/loans\?keep=1$/);
  await page.goForward();
  await expect(detail).toContainText("待入金核验");
  await detail.getByRole("button", { name: "关闭", exact: true }).last().click();
  await expect(page.getByRole("main").getByText("待入金核验", { exact: true })).toBeVisible();
  expect(submissions).toBe(1);
});
