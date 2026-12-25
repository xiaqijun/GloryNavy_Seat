// From web/ run: node tooling/member-requests-check.mjs
// Starts a clean browser profile. All business traffic stays inside this fixture.
import assert from "node:assert/strict";
import { chromium, expect as browserExpect } from "@playwright/test";

const entry = new URL(
  process.env.MEMBER_REQUESTS_URL || "http://127.0.0.1:5173/member.html",
);
assert.ok(
  entry.protocol === "http:" &&
    ["127.0.0.1", "localhost", "[::1]"].includes(entry.hostname),
  "MEMBER_REQUESTS_URL must point at the local member site",
);
if (entry.pathname === "/") entry.pathname = "/member.html";
const expect = browserExpect.configure({ timeout: 45000 });
const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
    : process.platform === "win32"
      ? { channel: "msedge" }
      : {},
);
const now = new Date().toISOString();
const button = (p, name) => p.getByRole("button", { name, exact: true });
const dialog = (p) => p.getByRole("dialog").last();
const go = (p, params = "") => {
  const link = new URL(entry);
  link.hash = "/requests" + (params ? "?" + params : "");
  return p.goto(link.href, { waitUntil: "domcontentloaded", timeout: 120000 });
};
async function scenario({
  admin = false,
  disabled = false,
  outage = false,
  workflow = false,
  width = 1920,
} = {}) {
  const context = await browser.newContext({
    viewport: { width, height: width === 1920 ? 1080 : 844 },
    serviceWorkers: "block",
    locale: "zh-CN",
  });
  const user = admin
    ? "aa9c3472-5eb7-4e32-a722-bd34b523fd10"
    : "ba9c3472-5eb7-4e32-a722-bd34b523fd11";
  const pilot = { id: "112", name: "QA Pilot" };
  const characters = [
    pilot,
    { id: "113", name: "QA Bravo" },
    { id: "114", name: "QA Charlie" },
  ].map((row) => ({ ...row, corporation_id: "10", account_id: user }));
  const corp = {
    id: "10",
    name: "QA Corporation",
    can_manage: admin,
    can_compensate: admin,
  };
  const modules = [
    "identity",
    "access",
    "system",
    "eve",
    "approval",
    "exchange",
    "loan",
  ];
  if (!disabled) modules.push("welfare");
  const policies = [
    "srp",
    "solo",
    "growth_gila",
    "activity_7",
    "supercarrier",
    "titan",
  ].map((kind) => ({
    kind,
    corporation_id: "10",
    version: "1",
    config: {
      enabled: true,
      project_name: "QA project",
      ship_type_id: "621",
      loss_application_days: 30,
    },
  }));
  function record(id, kind, state = "submitted", detail = {}) {
    return {
      id,
      kind,
      state,
      reference: "WF-20261225-" + id.padStart(6, "0"),
      account_id: user,
      corporation_id: "10",
      version: "1",
      award_minor: 0,
      created_at: now,
      updated_at: now,
      detail: {
        rule: policies.find((p) => p.kind === kind)?.config ?? {},
        description: "QA " + kind + " " + id,
        character_id: pilot.id,
        character_name: pilot.name,
        evidence: "QA ESI",
        ship_type_id: "621",
        killmail_id: "0",
        event_id: "0",
        contract_id: "0",
        ...detail,
      },
    };
  }
  const records = [
    record("152", "solo", "submitted", { killmail_id: "9101" }),
    record("125", "supercarrier", "approved", { contract_id: "2203" }),
    record("124", "growth_gila"),
  ];
  const data = {
    modules: modules.map((id) => ({ id, version: "0.1.0", api_version: 1 })),
    "identity/session": {
      authenticated: true,
      member_preview: true,
      session: {
        user_id: user,
        character: pilot,
        csrf_token: "test",
        expires_at: "2099-01-01T00:00:00Z",
      },
    },
    "identity/characters": {
      characters: characters.map((c) => ({
        ...c,
        status: "active",
        is_main: c.id === pilot.id,
      })),
    },
    "access/me": {
      administrator: admin,
      can_manage: admin,
      site_roles: [],
      characters: [],
    },
    "approval/context": {
      allowed: admin,
      sources: ["welfare"],
      corporations: [corp],
      people: [],
      unavailable: [],
    },
    "approval/items": {
      items: [],
      counts: { pending: 0, fulfillment: 0, exceptions: 0, information: 0 },
      next_cursor: "",
      unavailable: [],
    },
    "welfare/requests": {
      items: records,
      history: [],
      batches: [],
      next_cursor: "",
    },
    "welfare/context": {
      administrator: admin,
      characters: [
        ...characters,
        {
          ...characters[0],
          account_id: "other",
          id: "555",
          name: "Other account",
        },
        {
          ...characters[0],
          corporation_id: "11",
          id: "666",
          name: "Other corp",
        },
      ],
      corporations: [corp],
      policies,
    },
    "welfare/cases": { items: records, next_cursor: "" },
    "welfare/losses": {
      items: [
        {
          id: "9201",
          character_id: pilot.id,
          corporation_id: corp.id,
          ship_type_id: "621",
          ship_name: "Caracal",
          solar_system_id: "30000142",
          solar_system_name: "Jita",
          occurred_at: now,
          observed_at: now,
          items: [],
          reimbursement: {
            status: "available",
            kind: "",
            state: "",
            available_kinds: ["srp", "solo"],
            attendance_event_id: "8",
          },
        },
      ],
      next_cursor: "",
    },
    "welfare/growth/check": {
      state: "pending",
      remaining_sp: null,
      observed_at: null,
    },
    "welfare/capital/check": {
      state: "pending",
      case_id: "125",
      policy_version: "1",
      rate_bps: 1000,
    },
    "exchange/rewards/orders": {
      items: [
        {
          id: "152",
          version: "1",
          type_id: "621",
          recipient_id: pilot.id,
          recipient_name: pilot.name,
          name: "QA Exchange",
          note: "",
          quantity: 1,
          coins_minor: 2400,
          isk_per_coin: 1000,
          isk_value: 24000,
          reference: "EX-20261225-000152",
          state: "pending",
          created_at: now,
          can_withdraw: true,
        },
      ],
      next_cursor: "",
    },
    "loan/requests": {
      cases: [],
      contributions: [],
      guarantees: [],
      next_before: "",
      available_credit_minor: 0,
      lender_corporations: [],
    },
  };
  if (workflow) {
    data["exchange/rewards/orders"].items[0].can_withdraw = false;
    records.unshift(
      record("151", "srp", "information", { killmail_id: "9103" }),
    );
    data["welfare/requests"].batches = [
      { source: "welfare", id: "125" },
      { source: "exchange", id: "152" },
    ].map((row) => ({
      ...row,
      reference: "BATCH-20261225-000101",
      status: "awaiting_acceptance",
    }));
  }
  const commands = [],
    batches = [],
    errors = [],
    reads = [];
  await context.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== entry.origin) return route.abort();
    if (!url.pathname.startsWith("/api/")) {
      if (req.method() === "GET") return route.continue();
      return route.abort();
    }
    const api = url.pathname.replace(/^\/api\/v1\//, "");
    const ok = (data) => route.fulfill({ json: { data } });
    const fail = (status, message) =>
      route.fulfill({ status, json: { error: { code: "mock", message } } });
    if (req.method() === "GET") {
      reads.push(api);
      if (api === "welfare/requests" && outage)
        return fail(503, "QA source unavailable");
      if (
        api === "exchange/rewards/orders" &&
        url.searchParams.get("scope") !== "mine"
      )
        errors.push("Not an own-order read");
      if (api in data) return ok(data[api]);
      if (api.startsWith("eve/contracts/character/"))
        return ok({ items: [], next_cursor: "" });
      errors.push("Unexpected read: " + api);
      return fail(404, "Unexpected read");
    }
    if (req.method() !== "POST" || req.headers()["x-csrf-token"] !== "test") {
      errors.push("Unexpected method or missing CSRF at " + api);
      return fail(403, "QA write forbidden");
    }
    if (api === "welfare/commands") {
      const command = req.postDataJSON();
      commands.push(command);
      if (command.action === "resubmit" || command.action === "cancel") {
        const row = records.find((item) => item.id === command.id);
        if (!row || command.version !== row.version)
          return fail(409, "QA version conflict");
        row.state = command.action === "resubmit" ? "submitted" : "cancelled";
        row.version = String(Number(row.version) + 1);
        Object.assign(row.detail, command.detail);
        return ok(row);
      }
      const row = record("153", command.kind, "submitted", command.detail);
      records.unshift(row);
      return ok(row);
    }
    if (api === "welfare/activity/applications") {
      const body = await new Request(entry, {
        method: "POST",
        headers: { "content-type": req.headers()["content-type"] },
        body: req.postDataBuffer(),
      }).formData();
      const ids = body.getAll("character_id"),
        key = body.get("request_key");
      batches.push({ ids, key, images: body.getAll("images").length });
      const created = (batches.length === 1 ? ids.slice(0, -1) : ids).map(
        (id, i) =>
          record(
            String(200 + batches.length * 10 + i),
            "activity_7",
            "submitted",
            {
              character_id: id,
              activity_batch_key: key,
              character_name: characters.find((row) => row.id === id).name,
            },
          ),
      );
      records.unshift(...created);
      if (batches.length === 1) return fail(503, "QA partial failure");
      return ok({ cases: created });
    }
    errors.push("Unexpected write: " + api);
    return fail(403, "QA write forbidden");
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  return {
    page,
    commands,
    batches,
    reads,
    errors,
    finish: async () => {
      await context.close();
      assert.deepEqual(errors, []);
    },
  };
}

async function checks() {
  const s = await scenario(),
    p = s.page,
    form = dialog(p);
  try {
    await go(p, "new=srp&corp=10&pilot=112&km=9201");
    const submit = button(form, "提交申请");
    await expect(submit).toBeEnabled();
    await expect(form.getByText("Jita", { exact: true })).toBeVisible();
    await submit.click();
    await expect(form.getByText("请填写申请说明")).toBeVisible();
    assert.equal(s.commands.length, 0);
    await form.getByLabel("申请说明", { exact: true }).fill("QA reason");
    await submit.click();
    await expect.poll(() => s.commands.length).toBe(1);
    const command = s.commands[0];
    assert.equal(command.kind, "srp");
    assert.equal(command.action, "apply");
    assert.equal(command.corporation_id, "10");
    assert.equal(command.detail.character_id, "112");
    assert.equal(command.detail.killmail_id, "9201");
    assert.equal(command.detail.description, "QA reason");
    assert.equal(command.detail.event_id, "8");
    await expect(submit).toHaveCount(0);
    await expect
      .poll(() => s.reads.filter((k) => k === "welfare/requests").length)
      .toBeGreaterThan(1);

    await go(p, "new=solo&corp=10&km=9201");
    await expect(submit).toBeEnabled();
    await expect(form.getByText("待核价", { exact: true })).toBeVisible();
    await go(p, "new=growth");
    await expect(form.getByText("已有申请 #124")).toBeVisible();
    await expect(submit).toBeDisabled();
    await go(p, "new=supercarrier");
    await expect(form.getByText("已有申请 #125")).toBeVisible();
    await expect(submit).toBeDisabled();
    await button(form, "查看原单").click();
    await expect(p).toHaveURL(/detail=welfare-125/);
    await go(p, "new=titan");
    await expect(submit).toBeDisabled();
    await go(p, "new=activity&project=7");
    await expect(form.getByRole("checkbox")).toHaveCount(3);
    await expect(form.getByText(/Other account|Other corp/)).toHaveCount(0);
    await form.getByRole("checkbox", { name: "QA Bravo" }).check();
    await form.getByRole("checkbox", { name: "QA Charlie" }).check();
    await expect(submit).toBeDisabled();
    const image = form.locator("input[type=file]");
    await image.setInputFiles({
      name: "invalid.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("QA"),
    });
    await expect(
      form.getByRole("alert").filter({ hasText: "WebP" }),
    ).toBeVisible();
    await expect(submit).toBeDisabled();
    await image.setInputFiles({
      name: "qa.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await submit.click();
    const retry = button(form, "仅重试失败角色");
    await expect(retry).toBeEnabled();
    await expect(form.getByText("待重试 1 个角色")).toBeVisible();
    await p.keyboard.press("Escape");
    await expect(retry).toHaveCount(0);
    await go(p, "new=solo");
    await expect(submit).toBeEnabled();
    await go(p, "new=activity");
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect(retry).toHaveCount(0);
    assert.deepEqual(
      s.batches.map((b) => b.ids),
      [["112", "113", "114"], ["114"]],
    );
    assert.ok(s.batches[0].key && s.batches[0].key === s.batches[1].key);
    assert.deepEqual(
      s.batches.map((b) => b.images),
      [1, 1],
    );
    assert.equal(s.commands.length, 1);
    console.log(
      "PASS member · six welfare forms, ownership, KM, refresh, occupied claims, partial retry",
    );
  } finally {
    await s.finish();
  }
}
async function permissions() {
  const s = await scenario({ admin: true, width: 390 }),
    p = s.page;
  try {
    await go(p, "new=activity");
    await expect(dialog(p).getByRole("checkbox")).toHaveCount(3);
    await expect(dialog(p).getByText(/Other account|Other corp/)).toHaveCount(
      0,
    );
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    await go(p, "new=srp&corp=10&pilot=555&km=9201");
    await expect(dialog(p).getByText("没有可用角色")).toBeVisible();
    await expect(button(dialog(p), "提交申请")).toBeDisabled();
    assert.equal(s.commands.length, 0);
    console.log("PASS administrator · personal scope on mobile");
  } finally {
    await s.finish();
  }
}
async function crossSource() {
  const s = await scenario();
  const p = s.page;
  try {
    await go(p, "detail=welfare-152");
    await expect(dialog(p)).toContainText("PVP");
    await go(p, "detail=exchange-152");
    await expect(dialog(p)).toContainText("QA Exchange");
    await expect(dialog(p)).not.toContainText("QA solo 152");
    await go(p, "detail=welfare-152");
    await expect(dialog(p)).toContainText("PVP");
    await expect(dialog(p)).not.toContainText("QA Exchange");
    assert.ok(s.reads.includes("loan/requests"));
    console.log("PASS same ID · personal order and welfare stay separate");
  } finally {
    await s.finish();
  }
}
async function unavailable() {
  for (const disabled of [false, true]) {
    const s = await scenario({ disabled, outage: !disabled });
    const p = s.page;
    try {
      await go(p, disabled ? "new=srp" : "");
      if (disabled) {
        await expect(p.getByText("该申请不存在或无权查看")).toBeVisible();
        assert.equal(
          s.reads.some((x) => x.startsWith("welfare/")),
          false,
        );
        await expect(button(p, "提交申请")).toHaveCount(0);
      } else {
        await expect(p.getByText(/补损与福利记录暂不可用/)).toBeVisible();
      }
      await go(p, "detail=exchange-152");
      await expect(dialog(p)).toContainText("QA Exchange");
      assert.equal(s.commands.length, 0);
    } finally {
      await s.finish();
    }
  }
  console.log(
    "PASS missing permission and unavailable welfare source · remaining orders still accessible",
  );
}
async function processAndClaim() {
  const s = await scenario({ workflow: true });
  const p = s.page,
    sheet = dialog(p);
  try {
    await go(p, "detail=welfare-151");
    await button(sheet, "提交补充").click();
    await expect(sheet.getByText("请填写补充说明")).toBeVisible();
    assert.equal(s.commands.length, 0);
    await sheet.getByRole("textbox").fill("  QA evidence  ");
    await button(sheet, "提交补充").click();
    await expect(sheet).toHaveCount(0);
    await go(p, "detail=welfare-152");
    await button(sheet, "撤回申请").click();
    await expect(button(sheet, "确认撤销")).toBeVisible();
    assert.equal(s.commands.length, 1);
    await button(sheet, "确认撤销").click();
    await expect(sheet).toHaveCount(0);
    const [proof, withdraw] = s.commands;
    for (const c of s.commands) assert.match(c.request_key, /^[a-f0-9-]{36}$/i);
    assert.notEqual(proof.request_key, withdraw.request_key);
    assert.deepEqual(
      s.commands.map(({ request_key: _requestKey, ...rest }) => rest),
      [
        {
          id: "151",
          version: "1",
          action: "resubmit",
          corporation_id: "10",
          note: "QA evidence",
          detail: { evidence: "QA evidence" },
        },
        {
          id: "152",
          version: "1",
          action: "cancel",
          corporation_id: "10",
          note: "",
        },
      ],
    );
    await go(p, "view=todo");
    const claim = button(p, "查看合同");
    await expect(claim).toHaveCount(1);
    await expect(p.getByText("合并合同 · 2 项", { exact: true })).toBeVisible();
    await p.locator(".ac-filters input").first().fill("EX-20261225-000152");
    await expect(claim).toHaveCount(1);
    await claim.click();
    await expect(p).toHaveURL(/detail=exchange-152/);
    await expect(sheet).toContainText("BATCH-20261225-000101");
    await expect(sheet).toContainText("合并发放 · 2");
    await expect(sheet).toContainText("超级航母补贴 #125");
    await expect(sheet).toContainText("奖励兑换 #152");
    console.log(
      "PASS welfare supplement and withdrawal payloads · merged contract child search",
    );
  } finally {
    await s.finish();
  }
}
async function policyChecks() {
  const s = await scenario(),
    p = s.page,
    sheet = dialog(p);
  try {
    await go(p);
    const [base, mine] = await p.evaluate(async () =>
      Promise.all(
        ["context?corporation_id=10", "requests"].map(
          async (path) =>
            (await (await fetch("/api/v1/welfare/" + path)).json()).data,
        ),
      ),
    );
    const sample = mine.items.find((r) => r.kind === "supercarrier");
    const rules = [
      "srp",
      "solo",
      "growth_fitting_7",
      "activity_1",
      "supercarrier",
      "titan",
    ].map((kind) => ({
      ...base.policies[0],
      kind,
      config: {
        ...base.policies[0].config,
        enabled: !["srp", "solo"].includes(kind),
        subsidy_rate_bps: 1000,
      },
    }));
    await p.route("**/api/v1/welfare/context?*", (route) =>
      route.fulfill({ json: { data: { ...base, policies: rules } } }),
    );
    await p.route("**/api/v1/welfare/capital/check?*", (route) => {
      const id = new URL(route.request().url()).searchParams.get("contract_id");
      const check =
        id === "707"
          ? { state: "contract_invalid", reason: "items_pending" }
          : {
              state: "ready",
              purchase: {
                character_id: "113",
                character_name: "QA Bravo",
                contract_id: "701",
                ship_type_id: "11567",
                ship_name: "QA Titan",
                price_minor: 50000000,
                award_minor: 5000000,
                completed_at: now,
              },
            };
      return route.fulfill({
        json: { data: { policy_version: "1", rate_bps: 1000, ...check } },
      });
    });
    const submit = button(sheet, "提交申请");
    await go(p, "new=srp&corp=10&pilot=112&km=9201");
    await expect(submit).toBeEnabled();
    await go(p, "new=solo&corp=10&pilot=112&km=9201");
    await expect(submit).toBeEnabled();
    const contract = sheet.getByLabel(/购舰合同 ID/);
    await contract.fill("9223372036854775808");
    await expect(submit).toBeDisabled();
    await expect(sheet.getByText("请输入有效的合同 ID")).toBeVisible();

    await go(p, "new=supercarrier&contract=707");
    await expect(
      sheet.getByText("合同物品尚未同步，请先同步该角色的合同。"),
    ).toBeVisible();
    await expect(submit).toBeDisabled();
    await go(p, "new=activity&project=1");
    await sheet.locator("input[type=file]").setInputFiles({
      name: "renamed.png",
      mimeType: "image/png",
      buffer: Buffer.from("plain text"),
    });
    await submit.click();
    await expect(sheet.getByText(/最多上传 3 张/)).toBeVisible();
    assert.equal(s.batches.length, 0);

    const commands = [];
    await p.route("**/api/v1/welfare/commands", (route) => {
      const req = route.request();
      commands.push([req.headers()["x-csrf-token"], req.postDataJSON()]);
      return route.fulfill({
        json: {
          data: {
            ...sample,
            id: "701",
            kind: "titan",
            state: "submitted",
            detail: {
              ...sample.detail,
              character_id: "113",
              character_name: "QA Bravo",
              contract_id: "701",
            },
          },
        },
      });
    });
    await go(p, "new=titan&corp=10&contract=701");
    await expect(sheet.getByText("QA Titan")).toBeVisible();
    await expect(submit).toBeEnabled();
    await sheet.getByLabel("申请说明", { exact: true }).fill("  QA capital  ");
    await submit.click();
    await expect(sheet).toHaveCount(0);
    assert.equal(commands.length, 1);
    const [[csrf, body]] = commands;
    assert.equal(csrf, "test");
    assert.equal(body.kind, "titan");
    assert.equal(body.action, "apply");
    assert.deepEqual(body.detail, {
      contract_id: "701",
      description: "QA capital",
    });
    console.log(
      "PASS cash-loss flags, signed IDs, screenshot signature, purchase owner and contract status",
    );
  } finally {
    await s.finish();
  }
}
async function accountHistoryChecks() {
  const s = await scenario(),
    p = s.page,
    sheet = dialog(p);
  const release = Promise.withResolvers();
  try {
    await go(p);
    const [base, mine] = await p.evaluate(async () =>
      Promise.all(
        ["context?corporation_id=10", "requests"].map(
          async (path) =>
            (await (await fetch("/api/v1/welfare/" + path)).json()).data,
        ),
      ),
    );
    // Close the seed page before intercepting pagination. Otherwise its
    // initial query can race a reload and consume the first two cursors.
    await p.goto("about:blank");
    const old = mine.items.find((r) => r.kind === "growth_gila");
    const rules = base.policies.map((rule) =>
      rule.kind === "activity_7"
        ? { ...rule, config: { ...rule.config, claim_limit: 1 } }
        : rule,
    );
    const priorGrowth = {
      ...old,
      id: "94",
      corporation_id: "11",
      kind: "growth_fitting_42",
    };
    const other = {
      ...old,
      id: "93",
      corporation_id: "11",
      kind: "activity_7",
    };
    const own = {
      ...old,
      id: "92",
      kind: "activity_7",
      detail: {
        ...old.detail,
        character_id: "113",
        character_name: "QA Bravo",
      },
    };
    const cursors = [];
    await p.route("**/api/v1/welfare/context?*", (route) =>
      route.fulfill({ json: { data: { ...base, policies: rules } } }),
    );
    await p.route("**/api/v1/welfare/requests*", async (route) => {
      const before = new URL(route.request().url()).searchParams.get("before");
      cursors.push(before);
      if (before === "125") await release.promise;
      const page =
        before === "125"
          ? { items: [priorGrowth, other, own], next_cursor: "" }
          : { items: mine.items.slice(0, 2), next_cursor: "125" };
      return route.fulfill({ json: { data: { ...mine, ...page } } });
    });
    // Open a new document with a fresh query cache exactly once.
    await go(p, "new=growth");
    await expect(sheet.getByText("申请处理中", { exact: true })).toBeVisible();
    await expect(button(sheet, "查看原单")).toHaveCount(0);
    await expect.poll(() => cursors).toEqual([null, "125"]);
    release.resolve();
    await expect(sheet.getByText("已有申请 #94")).toBeVisible();
    await go(p, "new=activity&project=7");
    await expect(
      sheet.getByRole("checkbox", { name: "QA Pilot" }),
    ).toBeEnabled();
    await expect(
      sheet.getByRole("checkbox", { name: /QA Bravo/ }),
    ).toBeDisabled();
    await expect(
      sheet.getByRole("checkbox", { name: "QA Charlie" }),
    ).toBeEnabled();
    await expect(button(sheet, "查看原单")).toHaveCount(0);
    assert.equal(s.reads.includes("welfare/cases"), false);
    assert.deepEqual(cursors, [null, "125"]);
    await go(p, "new=growth");
    await button(sheet, "查看原单").click();
    await expect(p).toHaveURL(/detail=welfare-94/);
    await expect(sheet).toContainText("#94");
    console.log(
      "PASS delayed account history · growth across corps, activity scoped to one corp",
    );
  } finally {
    release.resolve();
    await s.finish();
  }
}
try {
  await accountHistoryChecks();
  await policyChecks();
  await processAndClaim();
  await checks();
  await permissions();
  await crossSource();
  await unavailable();
} finally {
  await browser.close();
}
