import { test, expect, type Page } from "@playwright/test";

test("旗舰 ISK 申请只填购舰合同并保留失败重试", async ({ page }, info) => {
  await setup(page, "zh-CN");
  await page.getByRole("button", { name: "申请", exact: true }).click();
  const modal = page.getByRole("dialog");
  const submit = modal.getByRole("button", { name: "提交申请", exact: true });
  const purchase = modal.getByRole("radio", { name: "Aeon purchase #901", exact: true });
  await expect(submit).toBeDisabled();
  await purchase.check();
  await expect(submit).toBeEnabled();
  const writes: Record<string, unknown>[] = [];
  await page.route("**/api/v1/welfare/commands", (route) => {
    writes.push(route.request().postDataJSON());
    if (writes.length === 1) {
      return route.fulfill({
        status: 409,
        json: { error: { code: "welfare_purchase_required", message: "请同步已完成的个人购舰合同" } },
      });
    }
    return route.fulfill({ json: { data: { ok: true } } });
  });
  await submit.click();
  await expect(modal.getByRole("alert")).toContainText("请同步");
  await expect(purchase).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("capital-apply.png"), fullPage: true });
  await submit.click();
  await expect(modal).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[0].detail).toEqual({ contract_id: "901" });
  expect(writes[0].request_key).toBeTruthy();
  expect(writes[1].request_key).toBe(writes[0].request_key);
});

const admin = "00000000-0000-4000-8000-000000000001",
  member = "00000000-0000-4000-8000-000000000002";
const rule = {
  enabled: true,
  effective_at: "",
  ship_type_id: "0",
  fitting_id: "0",
  skill_plan_id: "0",
  reference_minor: 0,
  day_zone: "",
  note: "",
  subsidy_rate_bps: 1250,
};
const purchase = {
  id: "901",
  owner_kind: "character",
  owner_id: "123",
  type: "item_exchange",
  status: "finished",
  checked_at: "2026-10-19T00:00:00Z",
  title: "Purchase",
  issuer_id: "456",
  issuer_name: "Capital Shipyard",
  issuer_corporation_id: "10",
  assignee_id: "123",
  acceptor_id: "123",
  price: "10000000000",
  reward: "0",
  issued: "2026-10-18T00:00:00Z",
  completed: "2026-10-18T01:00:00Z",
  content_token: "v1",
  for_corporation: false,
  items_ready: true,
  items: [
    { type_id: "23919", quantity: "1", name: "Aeon", included: true },
    {
      type_id: "13922",
      quantity: "4",
      name: "Capital Module " + "LongName".repeat(12),
      included: true,
    },
    { type_id: "999", quantity: "2", name: "", included: true },
  ],
};
const preview = {
  contract_id: "901",
  character_id: "123",
  character_name: "Capital Pilot",
  ship_type_id: "23919",
  ship_name: "Aeon",
  price_minor: 1000000000000,
  award_minor: 125000000000,
  completed_at: purchase.completed,
};
const baseItem = {
  id: "99",
  version: "1",
  account_id: member,
  corporation_id: "10",
  kind: "supercarrier",
  state: "submitted",
  award_minor: 0,
  reference: "WF-20261019-000099",
  claim_keys: [],
  created_at: "2026-10-19T00:00:00Z",
  updated_at: "2026-10-19T00:00:00Z",
  detail: {
    character_id: "123",
    character_name: "Capital Pilot",
    ship_type_id: "23919",
    contract_id: "901",
    killmail_id: "0",
    event_id: "0",
    occurred_at: "",
    description: "",
    evidence: "",
    rule,
    base_minor: 1000000000000,
    receipt: "",
    reviewer: "",
    executor: "",
    review_note: "",
    policy_version: "1",
    alliance: "",
    discipline: false,
    purchase,
  },
};

async function setup(
  page: Page,
  language: string,
  review = false,
  initialState = "contract_required",
  caseState = "submitted",
  evidence: "complete" | "missing" = "complete",
) {
  let state = initialState,
    failed = false,
    listFailed = false;
  let contractTitle = "Aeon purchase";
  const searches: string[] = [];
  const commands: Record<string, any>[] = [];
  const item = {
    ...baseItem,
    detail: {
      ...baseItem.detail,
      purchase: evidence === "missing" ? undefined : purchase,
    },
    state: caseState,
    award_minor: caseState === "submitted" ? 0 : 125000000000,
  };
  const row = {
    source: "welfare",
    id: "99",
    version: "1",
    account_id: member,
    applicant: "Capital Pilot",
    corporation_id: "10",
    kind: "supercarrier",
    state: caseState,
    status: "",
    recipient: "Capital Pilot",
    title: "Aeon",
    reference: item.reference,
    amount_minor: item.award_minor,
    unit: "isk",
    time: item.created_at,
    action: "",
    actions: caseState === "approved"
      ? ["revert_approval", "handoff"]
      : ["approve", "reject", "information"],
    payload: item,
  };
  await page.addInitScript(
    (l) => localStorage.setItem("glorynavy.locale", l),
    language,
  );
  await page.route("https://images.evetech.net/**", (r) => r.abort());
  await page.route("**/api/v1/**", (r) => {
    const url = new URL(r.request().url()),
      path = url.pathname;
    let data: unknown = {};
    if (path === "/api/v1/modules")
      data = [
        "system",
        "identity",
        "eve",
        "access",
        "exchange",
        "welfare",
        ...(review ? ["approval"] : []),
      ].map((id) => ({ id, api_version: 1, version: "0.1.0" }));
    else if (path === "/api/v1/identity/session")
      data = {
        authenticated: true,
        session: {
          user_id: review ? admin : member,
          character: { id: "123", name: "Capital Pilot" },
          csrf_token: "csrf",
          expires_at: "2099-01-01T00:00:00Z",
        },
      };
    else if (path === "/api/v1/access/me")
      data = {
        administrator: review,
        can_manage: review,
        can_manage_sync: false,
        site_roles: [],
        characters: [],
      };
    else if (path === "/api/v1/welfare/context")
      data = {
        administrator: review,
        corporations: [
          {
            id: "10",
            name: "Glory Navy",
            can_manage: review,
            can_compensate: review,
          },
        ],
        characters: [
          {
            id: "123",
            name: "Capital Pilot",
            account_id: review ? admin : member,
            corporation_id: "10",
          },
          {
            id: "124",
            name: "Capital Alt",
            account_id: review ? admin : member,
            corporation_id: "10",
          },
        ],
        policies: ["supercarrier", "titan"].map((kind) => ({
          corporation_id: "10",
          kind,
          version: "2",
          config: { ...rule, subsidy_rate_bps: 2500 },
        })),
      };
    else if (path.startsWith("/api/v1/eve/contracts/character/")) {
      if (listFailed)
        return r.fulfill({
          status: 503,
          json: { error: { message: "List unavailable" } },
        });
      searches.push(url.search);
      const character = path.endsWith("/124") ? "124" : "123";
      const entity = (id: string, name: string) => ({
        id,
        name,
        category: "character",
      });
      const row = (id: string, label: string) => ({
        id,
        title: label,
        summary: "Aeon × 1",
        type: "item_exchange",
        status: "finished",
        availability: "private",
        for_corporation: false,
        issuer: entity("456", "Seller"),
        assignee: entity(character, "Pilot"),
        acceptor: entity(character, "Pilot"),
        start: entity("1", "Station"),
        end: entity("1", "Station"),
        price: "10000000000",
        reward: "0",
        collateral: null,
        buyout: null,
        volume: "1",
        days_to_complete: null,
        date_issued: purchase.issued,
        date_expired: "2026-11-01T00:00:00Z",
        date_accepted: purchase.completed,
        date_completed: purchase.completed,
        checked_at: purchase.checked_at,
      });
      const q = url.searchParams.get("q");
      const before = url.searchParams.get("before");
      data = {
        items:
          character === "124" || q === "missing"
            ? []
            : before
              ? [row("900", "Earlier purchase")]
              : [
                  row("901", contractTitle),
                  row("902", "Other purchase"),
                  {
                    ...row("903", "Sold contract"),
                    acceptor: entity("456", "Seller"),
                    issuer: entity("123", "Pilot"),
                  },
                  {
                    ...row("904", "Corporate contract"),
                    for_corporation: true,
                  },
                ].filter(
                  (c) =>
                    !q ||
                    `${c.id} ${c.title} ${c.summary} Seller`
                      .toLowerCase()
                      .includes(q.replace(/^#/, "").toLowerCase()),
                ),
        next_cursor: character === "123" && !q && !before ? "900" : "",
      };
    } else if (path === "/api/v1/welfare/capital/check") {
      if (failed)
        return r.fulfill({
          status: 503,
          json: { error: { message: "Contract unavailable" } },
        });
      const id = url.searchParams.get("contract_id");
      const ready = state === "contract_required" && id === "901";
      data = {
        state: ready
          ? "ready"
          : state === "contract_required" && id
            ? "contract_invalid"
            : state,
        policy_version: "2",
        rate_bps: 1250,
        ...(ready ? { purchase: preview } : {}),
        ...(id === "902" ? { reason: "ship_missing" } : {}),
        ...(state === "pending" ? { case_id: "99" } : {}),
      };
    } else if (path === "/api/v1/welfare/cases")
      data = {
        items: url.searchParams.get("kind") === "supercarrier" ? [item] : [],
        next_cursor: "",
      };
    else if (path === "/api/v1/welfare/cases/99")
      data = {
        item,
        history: [
          {
            action: "apply",
            created_at: item.created_at,
            note: "Application received",
          },
        ],
      };
    else if (path === "/api/v1/approval/context")
      data = {
        allowed: true,
        sources: ["welfare"],
        corporations: [{ id: "10", name: "Glory Navy" }],
        people: [{ id: member, name: "Capital Pilot" }],
        unavailable: [],
      };
    else if (path === "/api/v1/approval/items")
      data = {
        items: [row],
        counts: { pending: 1, fulfillment: 0, exceptions: 0, history: 0 },
        next_cursor: "",
        unavailable: [],
      };
    else if (path === "/api/v1/approval/items/welfare/99") data = row;
    else if (path === "/api/v1/welfare/settlements") data = { items: [], resolved: true };
    else if (path === "/api/v1/welfare/commands") {
      commands.push(r.request().postDataJSON());
      data = { ok: true };
    }
    return r.fulfill({ json: { data } });
  });
  await page.goto(review ? "/approvals?source=welfare&id=99" : "/welfare");
  if (review) {
    await page.getByRole("dialog").getByRole("heading", { name: /#99\b/ }).waitFor();
  } else {
    await page
      .getByRole("button", {
        name: language === "en" ? "Capital subsidies" : "旗舰补贴",
        exact: true,
      })
      .click();
  }
  return {
    commands,
    searches,
    setContractTitle: (v: string) => {
      contractTitle = v;
    },
    failList: (v: boolean) => {
      listFailed = v;
    },
    setState: (v: string) => {
      state = v;
    },
    fail: (v: boolean) => {
      failed = v;
    },
  };
}

test("旗舰 ISK 申请仅提交选定的购舰合同，失败后保留选择和请求编号", async ({ page }) => {
  await setup(page, "zh-CN");
  await page.getByRole("button", { name: "申请", exact: true }).click();
  const modal = page.getByRole("dialog");
  const contract = modal.getByRole("radio", { name: /#901$/ });
  const submit = modal.getByRole("button", { name: "提交申请", exact: true });
  await expect(submit).toBeDisabled();
  await contract.check();
  await expect(submit).toBeEnabled();
  const writes: { detail: unknown; request_key: string }[] = [];
  await page.route("**/api/v1/welfare/commands", (route) => {
    writes.push(route.request().postDataJSON());
    return writes.length === 1
      ? route.fulfill({
          status: 409,
          json: { error: { code: "welfare_purchase_required", message: "请同步已完成的个人购舰合同" } },
        })
      : route.fulfill({ json: { data: { id: "99" } } });
  });
  await submit.click();
  await expect(modal.getByRole("alert")).toContainText("请同步");
  await expect(contract).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await submit.click();
  await expect(modal).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[0].detail).toEqual({ contract_id: "901" });
  expect(writes[1].detail).toEqual(writes[0].detail);
  expect(writes[0].request_key).toBeTruthy();
  expect(writes[1].request_key).toBe(writes[0].request_key);
});

for (const language of ["zh-CN", "en"]) {
  const en = language === "en";
  test(`${language} handles loading, long titles and IME confirmation`, async ({
    page,
  }) => {
    const ctl = await setup(page, language);
    ctl.setContractTitle("A".repeat(180));
    let resume!: () => void;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    await page.route("**/api/v1/eve/contracts/character/*?**", async (r) => {
      await gate;
      await r.fallback();
    });
    await page
      .getByRole("button", { name: en ? "Apply" : "申请", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    const submit = dialog.getByRole("button", {
      name: en ? "Submit application" : "提交申请",
      exact: true,
    });
    await expect(
      dialog.getByRole("region", {
        name: en ? "Purchase contract" : "购舰合同",
        exact: true,
      }),
    ).toContainText(en ? "Loading" : "正在读取");
    await expect(submit).toBeDisabled();
    resume();
    await dialog.getByRole("radio", { name: /#901$/ }).check();
    await expect(submit).toBeEnabled();
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    expect(
      await dialog.locator(".welfare-capital-contract").evaluateAll((rows) =>
        rows.every((row) => {
          const box = row.getBoundingClientRect();
          return Array.from(row.children).every(
            (child) => child.getBoundingClientRect().bottom <= box.bottom,
          );
        }),
      ),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const search = dialog.getByRole("textbox", {
      name: en ? "Search purchase contracts" : "搜索购舰合同",
    });
    await search.fill("Aeon");
    const count = ctl.searches.length;
    await search.dispatchEvent("keydown", {
      key: "Enter",
      code: "Enter",
      keyCode: 229,
      isComposing: true,
      bubbles: true,
    });
    expect(ctl.commands).toHaveLength(0);
    expect(ctl.searches).toHaveLength(count);
    await search.press("Enter");
    await expect
      .poll(() =>
        ctl.searches.some((q) => new URLSearchParams(q).get("q") === "Aeon"),
      )
      .toBe(true);
  });
  test(`${language} searches, paginates and resets on character changes`, async ({
    page,
  }, info) => {
    const ctl = await setup(page, language);
    await page
      .getByRole("button", { name: en ? "Apply" : "申请", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    const submit = dialog.getByRole("button", {
      name: en ? "Submit application" : "提交申请",
      exact: true,
    });
    await expect(
      dialog.getByRole("radio", { name: /Sold contract/ }),
    ).toHaveCount(0);
    await expect(
      dialog.getByRole("radio", {
        name: "Corporate contract #904",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("radio", { name: "Earlier purchase #900", exact: true }),
    ).toBeVisible();
    await expect(dialog).toContainText(
      en ? "4 contracts loaded" : "已加载 4 份合同",
    );
    expect(
      ctl.searches.some((q) => new URLSearchParams(q).get("before") === "900"),
    ).toBe(true);
    const search = dialog.getByRole("textbox", {
      name: en ? "Search purchase contracts" : "搜索购舰合同",
    });
    await search.fill(" #901 ");
    await search.press("Enter");
    await expect(dialog.getByRole("radio")).toHaveCount(1);
    await expect
      .poll(() =>
        ctl.searches.some((q) => new URLSearchParams(q).get("q") === "#901"),
      )
      .toBe(true);
    expect(ctl.commands).toHaveLength(0);
    await dialog
      .getByRole("radio", { name: "Aeon purchase #901", exact: true })
      .focus();
    await page.keyboard.press("Space");
    await expect(submit).toBeEnabled();
    await search.fill("missing");
    await expect(submit).toBeDisabled();
    await dialog
      .getByRole("button", { name: en ? "Search" : "搜索", exact: true })
      .click();
    await expect(
      dialog.getByText(
        en ? "No eligible contracts on this page" : "当前没有可选合同",
        {
          exact: true,
        },
      ),
    ).toBeVisible();
    await dialog
      .getByRole("button", {
        name: en ? "Clear search" : "清除搜索",
        exact: true,
      })
      .click();
    await dialog
      .getByRole("radio", { name: "Aeon purchase #901", exact: true })
      .check();
    await expect(submit).toBeEnabled();
    await page.screenshot({
      path: `../.local/purchase-evidence/picker-${language}-${info.project.name}.png`,
      fullPage: true,
    });
    expect(
      await dialog.locator(".welfare-capital-contract").evaluateAll((rows) =>
        rows.every((row) => {
          const box = row.getBoundingClientRect();
          return Array.from(row.children).every(
            (child) => child.getBoundingClientRect().bottom <= box.bottom,
          );
        }),
      ),
    ).toBe(true);
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await dialog
      .getByRole("combobox", { name: en ? "Purchasing character" : "购舰角色" })
      .click();
    await page
      .getByRole("option", { name: "Capital Alt", exact: true })
      .click();
    await expect(submit).toBeDisabled();
    await expect(dialog.getByRole("radio")).toHaveCount(0);
    expect(ctl.commands).toHaveLength(0);
    expect(
      ctl.searches.every(
        (q) =>
          new URLSearchParams(q).get("type") === "item_exchange" &&
          new URLSearchParams(q).get("status") === "finished",
      ),
    ).toBe(true);
  });
  test(`${language} contract-list failure is retryable`, async ({ page }) => {
    const ctl = await setup(page, language);
    ctl.failList(true);
    await page
      .getByRole("button", { name: en ? "Apply" : "申请", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("List unavailable");
    await expect(
      dialog.getByRole("button", {
        name: en ? "Submit application" : "提交申请",
        exact: true,
      }),
    ).toBeDisabled();
    ctl.failList(false);
    await dialog
      .getByRole("button", { name: en ? "Retry" : "重试", exact: true })
      .click();
    await expect(
      dialog.getByRole("radio", { name: "Aeon purchase #901", exact: true }),
    ).toBeVisible();
  });
  test(`${language} previews purchase and invalidates it on edits`, async ({
    page,
  }, info) => {
    const ctl = await setup(page, language);
    await page
      .getByRole("button", { name: en ? "Apply" : "申请", exact: true })
      .click();
    const submit = page.getByRole("button", {
      name: en ? "Submit application" : "提交申请",
      exact: true,
    });
    await expect(submit).toBeDisabled();
    const input = page.getByRole("radio", {
      name: "Aeon purchase #901",
      exact: true,
    });
    await input.check();
    await expect(submit).toBeEnabled();
    await expect(
      page.getByRole("region", {
        name: en ? "Purchase contract check" : "购舰合同核验",
      }),
    ).toContainText("1.25B ISK");
    await page.screenshot({
      path: `../.local/purchase-evidence/preview-${language}-${info.project.name}.png`,
      fullPage: true,
    });
    await page
      .getByRole("radio", { name: "Other purchase #902", exact: true })
      .check();
    await expect(submit).toBeDisabled();
    await expect(
      page.getByText(
        en
          ? "This contract contains no ship and cannot be used for a capital subsidy."
          : "该合同没有舰船，不能用于旗舰补贴。",
        { exact: true },
      ),
    ).toBeVisible();
    await input.check();
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect.poll(() => ctl.commands.length).toBe(1);
    expect(ctl.commands[0]).toMatchObject({
      action: "apply",
      kind: "supercarrier",
      detail: { contract_id: "901" },
    });
    expect(Object.keys(ctl.commands[0].detail)).toEqual(["contract_id"]);
  });
  test(`${language} existing application is accessible and uses frozen rate`, async ({
    page,
  }, info) => {
    await setup(page, language, false, "pending");
    await page
      .getByRole("button", { name: en ? "View application" : "查看申请" })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("12.5%");
    await expect(dialog).not.toContainText("25%");
    await expect(dialog).toContainText("1.25B ISK");
    await expect(
      page.getByRole("list", { name: en ? "Subsidy progress" : "补贴进度" }),
    ).toBeVisible();
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await page.screenshot({
      path: `../.local/purchase-evidence/detail-${language}-${info.project.name}.png`,
      fullPage: true,
    });
    await expect(
      page.getByRole("button", { name: en ? "Approve" : "批准", exact: true }),
    ).toHaveCount(0);
  });
  test(`${language} approval uses the frozen capital details`, async ({
    page,
  }) => {
    const ctl = await setup(page, language, true);
    await expect(
      page.getByRole("dialog").getByText("1,250,000,000 ISK", { exact: true }),
    ).toBeVisible();
    await page
      .getByLabel(en ? "Action note" : "处理说明", { exact: true })
      .fill("Reviewed purchase");
    await page
      .getByRole("button", { name: en ? "Approve" : "批准", exact: true })
      .click();
    await expect.poll(() => ctl.commands.length).toBe(1);
    expect(ctl.commands[0]).toMatchObject({
      action: "approve",
      id: "99",
      version: "1",
      note: "Reviewed purchase",
      detail: { base_minor: 1000000000000 },
    });
  });
  test(`${language} approval displays the saved purchase and all its items`, async ({
    page,
  }, info) => {
    const ctl = await setup(page, language, true);
    const evidence = page.getByRole("region", {
      name: en ? "Purchase contract details" : "购舰合同明细",
    });
    await expect(evidence).toBeVisible();
    await expect(evidence).toContainText("Capital Shipyard");
    await expect(evidence).toContainText("Capital Pilot");
    await expect(evidence).toContainText("10B ISK");
    await expect(evidence.locator('[title="10,000,000,000 ISK"]')).toHaveCount(
      1,
    );
    await expect(evidence).toContainText("2026");
    const items = evidence.getByRole("list", {
      name: en ? "Contract items" : "合同物品",
    });
    await expect(items.getByRole("listitem")).toHaveCount(3);
    await expect(items).toContainText("Aeon");
    await expect(items).toContainText("× 4");
    await expect(items).toContainText(en ? "Item #999" : "物品 #999");
    await evidence.scrollIntoViewIfNeeded();
    expect(
      await evidence.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    expect(await items.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    expect(ctl.searches).toHaveLength(0);
    expect(ctl.commands).toHaveLength(0);
    await page.screenshot({
      path: `../.local/purchase-evidence/evidence-${language}-${info.project.name}.png`,
      fullPage: true,
    });
  });
  test(`${language} old applications explicitly show missing purchase evidence`, async ({
    page,
  }) => {
    const ctl = await setup(
      page,
      language,
      true,
      "pending",
      "submitted",
      "missing",
    );
    await expect(
      page.getByText(
        en ? "Purchase contract details were not saved" : "未保存购舰合同明细",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("region", {
        name: en ? "Purchase contract details" : "购舰合同明细",
      }),
    ).toHaveCount(0);
    expect(ctl.searches).toHaveLength(0);
    expect(ctl.commands).toHaveLength(0);
  });
  test(`${language} payout shows exact contract handoff and current stage`, async ({
    page,
  }, info) => {
    await setup(page, language, true, "pending", "approved");
    await expect(
      page.getByLabel(en ? "Payment amount / ISK" : "支付金额 / ISK", {
        exact: true,
      }),
    ).toHaveValue("1250000000");
    await expect(
      page.getByLabel(en ? "Contract settlement ID" : "合同结算 ID", {
        exact: true,
      }),
    ).toHaveValue(baseItem.reference);
    await expect(
      page.getByRole("dialog").getByText(en ? "Pending delivery" : "待交付", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: en ? "Copy contract ID" : "复制合同 ID",
        exact: true,
      }),
    ).toHaveCount(0);
    await page.screenshot({
      path: `../.local/purchase-evidence/payout-${language}-${info.project.name}.png`,
      fullPage: true,
    });
  });
  test(`${language} errors and claimed status block submission`, async ({
    page,
  }) => {
    const ctl = await setup(page, language);
    ctl.fail(true);
    await page
      .getByRole("button", { name: en ? "Apply" : "申请", exact: true })
      .click();
    await page
      .getByRole("radio", { name: "Aeon purchase #901", exact: true })
      .check();
    const submit = page.getByRole("button", {
      name: en ? "Submit application" : "提交申请",
      exact: true,
    });
    await expect(page.getByRole("dialog")).toContainText(
      "Contract unavailable",
    );
    await expect(submit).toBeDisabled();
    ctl.fail(false);
    ctl.setState("claimed");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: en ? "Retry" : "重试", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      en ? "Claimed" : "已领取",
    );
    await expect(submit).toBeDisabled();
    expect(ctl.commands).toHaveLength(0);
  });
}
