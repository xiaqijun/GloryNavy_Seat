import { expect, test } from "@playwright/test";

test("工作台两处兑换状态与申请详情一致", async ({ page }) => {
  const pilot = { id: "112", name: "QA Pilot" };
  const now = "2026-12-28T01:00:00Z";
  const reference = "BATCH-20261228-000007";
  const cases = [
    ["152", "waiting_contract", "合同同步异常"],
    ["153", "awaiting_acceptance", "待领取"],
    ["154", "evidence_unavailable", "核验异常"],
  ] as const;
  const fixtures: Record<string, unknown> = {
    modules: ["system", "identity", "access", "eve", "exchange", "welfare"].map(
      (id) => ({ id, version: "0.1.0", api_version: 1 }),
    ),
    "identity/session": {
      authenticated: true,
      member_preview: true,
      session: { user_id: "pilot", character: pilot, csrf_token: "test", expires_at: "2099-01-01T00:00:00Z" },
    },
    "identity/characters": { characters: [{ ...pilot, is_main: true, status: "active" }] },
    "access/me": { administrator: false, can_manage: false, can_manage_sync: false, site_roles: [], characters: [] },
    "exchange/rewards": {
      admin: false, version: "1", isk_per_coin: 100, rewards: [], next_cursor: "",
      earned_minor: 10000, spent_minor: 0, reserved_minor: 7200, available_minor: 2800,
    },
    "exchange/rewards/orders": {
      items: cases.map(([id, status]) => ({
        id, state: "pending", version: "1", type_id: "621", name: "QA Pack",
        recipient_id: pilot.id, recipient_name: pilot.name, units: 2, quantity: 20,
        coins_minor: 2400, isk_per_coin: 100, isk_value: 2400, note: "", created_at: now,
        can_withdraw: false, delivery: { status, checked_at: now, contracts: [] },
      })),
      next_cursor: "",
    },
    "welfare/requests": {
      items: [], history: [], next_cursor: "",
      batches: [{ source: "exchange", id: "152", reference, status: "waiting_contract", contract_check: "sync_error" }],
    },
  };
  const writes: string[] = [];
  const scopes: (string | null)[] = [];
  const summaries: (string | null)[] = [];
  await page.addInitScript(() => localStorage.setItem("glorynavy.locale", "zh-CN"));
  await page.route("https://images.evetech.net/**", (r) => r.abort());
  await page.route("**/api/v1/**", (route) => {
    const req = route.request();
    const { pathname, searchParams } = new URL(req.url());
    const path = pathname.slice("/api/v1/".length);
    if (req.method() !== "GET") {
      writes.push(path);
      return route.abort();
    }
    if (path === "exchange/rewards/orders") scopes.push(searchParams.get("scope"));
    if (path === "welfare/requests") summaries.push(searchParams.get("summary"));
    return route.fulfill({ json: { data: fixtures[path] ?? {} } });
  });

  await page.goto("/member.html#/workspace");
  for (const [id, , label] of cases) {
    const link = 'a[href*="detail=exchange-' + id + '"]';
    await expect(page.locator(".lm-inbox " + link)).toContainText(label);
    await expect(page.locator(".lm-orders " + link)).toContainText(label);
  }
  expect(scopes).toEqual(["mine"]);
  expect(summaries).toEqual(["1"]);
  const order = page.locator('.lm-orders a[href*="detail=exchange-152"]');
  await expect(order.locator("b").first()).toHaveText("QA Pack × 2");
  await order.click();
  await expect(page).toHaveURL(/#\/requests\?detail=exchange-152$/);
  const detail = page.getByRole("dialog").last();
  await expect(detail).toContainText("合同同步异常");
  await expect(detail).toContainText(reference);
  expect(scopes.every((scope) => scope === "mine")).toBe(true);
  expect(writes).toEqual([]);
});
