export async function checkMemberOperations(open, check, expect) {
  const pick = async (p, scope, label, name) => {
    await scope.getByRole("combobox", { name: label, exact: true }).click();
    await p.getByRole("option", { name, exact: true }).click();
  };
  for (const [width, height] of [
    [1920, 1080],
    [390, 844],
  ]) {
    const p = await open(width, height, "admin"),
      m = p.locator("main").first(),
      modal = p.getByRole("dialog");
    const act = (name) => m.getByRole("button", { name, exact: true });
    await check(p, "operations", "Glory Navy · DEMO");
    await expect(m.locator(".operations-finance-total strong")).toHaveText("—");
    await expect(m.getByRole("link", { name: "建筑管理" })).toHaveAttribute(
      "href",
      /structures\?corporation_id=10/,
    );
    await expect(m.getByRole("link", { name: "查看钱包" })).toHaveCount(2);
    for (const a of await m.getByRole("link", { name: "查看钱包" }).all())
      await expect(a).toHaveAttribute("href", /wallet\?owner=10/);
    await expect(m.getByRole("link", { name: "查看补损" })).toHaveAttribute(
      "href",
      /welfare\?corp=10/,
    );
    await pick(p, m, "税收排行时间范围", "自定义时间");
    const from = m.getByLabel("开始日期"),
      until = m.getByLabel("结束日期");
    const original = await until.inputValue();
    await until.fill("2099-01-01");
    await expect(m).toContainText("请选择有效的时间范围");
    await until.fill(original);
    await from.fill(original);
    await expect(m).not.toContainText("请选择有效的时间范围");
    await m.getByRole("link", { name: "建筑管理" }).click();
    await expect(m).toContainText("北辰");
    await check(p, "operations", "Glory Navy · DEMO");
    const recent = m.locator(".operations-event-list a").first();
    await expect(m).toContainText(/周末巡航|新人训练|暂无活动记录/);
    if (await recent.count()) {
      await expect(recent).toContainText("待集结");
      await recent.click();
      await expect(p).toHaveURL(/attendance\?view=events&event=\d+/);
      await expect(m).toContainText(/周末巡航|新人训练/);
    }
    console.log("PASS operations links, tax and waiting wallet", width);
    await check(p, "rewards", "巡航物资 1");
    await expect(m).toContainText("872");
    const search = m.getByLabel("搜索奖励", { exact: true });
    await search.fill("不存在的物资");
    await expect(m).toContainText("暂无匹配奖励");
    await search.fill("34");
    await expect(m).toContainText("三钛合金补给");
    await expect(m).not.toContainText("类晶体胶矿补给");
    await search.fill("");
    await pick(p, m, "上架状态", "未上架");
    await expect(m).toContainText("巡航物资 7");
    await expect(m).not.toContainText("巡航物资 1");
    await pick(p, m, "上架状态", "全部状态");
    await act("果壳币价值").click();
    await expect(modal.locator("input").first()).toHaveValue("1000000");
    await p.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
    console.log("PASS catalog", width);
    await check(p, "sentry", "配置收费");
    const config = m.getByRole("button", { name: /配置收费/ });
    const monitor = modal.getByLabel(/监控奖励价格/);
    await config.click();
    await monitor.fill("0");
    await p.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
    await config.click();
    await expect(monitor).toHaveValue("2.00");
    await p.keyboard.press("Escape");
    await expect(m).toContainText("暂无消费或奖励记录");
    console.log("PASS pricing cancel", width);
    await p.close();
  }

  const admin = await open(1920, 1080, "admin"),
    main = admin.locator("main").first(),
    modal = admin.getByRole("dialog");
  const action = (name) => main.getByRole("button", { name, exact: true });
  await check(admin, "rewards", "巡航物资 1");
  for (const [name, rate] of [
    ["PAP兑换比例", "10"],
    ["联盟 PAP兑换比例", "50"],
  ]) {
    await action(name).click();
    await expect(modal.getByRole("spinbutton")).toHaveValue(rate);
    await admin.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
  }
  await action("兑换设置 · 巡航物资 1").click();
  const stock = modal.getByRole("spinbutton", { name: "可用库存（份）" });
  await expect(stock).toHaveValue("872");
  await stock.fill("731");
  await pick(admin, modal, "定价方式", "手动定价");
  await modal.getByRole("button", { name: "保存", exact: true }).click();
  await expect(modal).toHaveCount(0);
  await expect(main).toContainText("731");
  await main.getByRole("link", { name: /兑换中心/ }).click();
  await expect(main).toContainText("巡航物资 1");
  await expect(main).toContainText("731");
  console.log("PASS stock and rates");
  await check(admin, "sentry", "配置收费");
  const edit = main.getByRole("button", { name: /配置收费/ });
  await edit.click();
  const reward = modal.getByLabel(/监控奖励价格/);
  const save = modal.getByRole("button", { name: "保存收费配置" });
  await reward.fill("-1");
  await expect(save).toBeDisabled();
  await reward.fill("0");
  const priceRequest = admin.waitForRequest((request) =>
    request.method() === "PUT" && request.url().endsWith("/api/v1/sentry/time-pricing")
  );
  await save.click();
  expect((await priceRequest).postDataJSON()).not.toHaveProperty("charging_enabled");
  await expect(modal).toHaveCount(0);
  await expect(
    main.locator(".sentry-usage-metric").filter({ hasText: "监控奖励价格" }),
  ).toContainText("0.00");
  await admin.close();
  console.log("PASS demo pricing");
  const member = await open(390, 844, "member"),
    content = member.locator("main").first();
  for (const key of ["operations", "rewards"])
    await check(member, key, "当前身份无权查看该页面");
  await check(member, "exchange", "巡航物资 1");
  await expect(content).toContainText("731");
  await expect(content).not.toContainText("巡航物资 7");
  await check(member, "sentry", "创建预警密钥");
  await expect(content.getByRole("button", { name: /配置收费/ })).toHaveCount(
    0,
  );
  await expect(
    content.locator(".sentry-usage-metric").filter({ hasText: "监控奖励价格" }),
  ).toContainText("0.00");
  console.log("PASS ordinary member pricing and roles");
  // Fail the demo request locally, then verify one explicit retry with the same operation.
  const requests = [];
  await member.route("**/api/v1/sentry/keys", (route) => {
    if (route.request().method() !== "POST") return route.continue();
    requests.push(route.request().postDataJSON().request_key);
    return route.fulfill({
      status: 409,
      json: {
        error: { code: "conflict", message: "演示创建失败" },
        request_id: "demo",
      },
    });
  });
  const create = content.getByRole("button", {
    name: "创建预警密钥",
    exact: true,
  });
  await create.click();
  await expect(content).toContainText("演示创建失败");
  await content.getByRole("button", { name: "重试", exact: true }).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(!!requests[0] && requests[0] === requests[1]).toBe(true);
  await member.close();
  // Historical data is simulated here. The demo never reaches the remote Sentry service.
  const usage = await open(390, 844, "member");
  const area = usage.locator("main").first();
  const render = (route, data) =>
    route.fulfill({ status: 200, json: { data, request_id: "stage" } });
  const interval = {
    started_at: "2026-12-01T10:00:00Z",
    ended_at: "2026-12-01T10:15:00Z",
    duration_seconds: 900,
    system_id: "Jita",
    coins_minor: 50,
  };
  const charge = {
    ...interval,
    id: "1",
    grant_id: "demo",
    interval_id: "first",
    state: "settled",
    unit_seconds: 3600,
    unit_price_minor: 200,
    expires_at: "2026-12-01T11:00:00Z",
  };
  const as_of = "2026-12-02T10:00:00Z";
  await usage.route("**/api/v1/sentry/alert-consumptions**", (route) => {
    const older = new URL(route.request().url()).searchParams.has("before");
    const items = older
      ? [
          {
            ...charge,
            id: "2",
            interval_id: "older",
            system_id: "Amarr",
            started_at: "2026-11-30T10:00:00Z",
            ended_at: "2026-11-30T10:15:00Z",
          },
        ]
      : [charge];
    return render(route, { items, next_cursor: older ? "" : "earlier", as_of });
  });
  await usage.route("**/api/v1/sentry/monitor-rewards", (route) =>
    render(route, {
      items: [
        { ...interval, system_name: "Jita", contribution_id: "one" },
        {
          ...interval,
          system_name: "Dodixie",
          system_id: "Dodixie",
          contribution_id: "two",
        },
      ],
      total_count: 2,
      total_minor: 100,
      as_of,
    }),
  );
  await usage.route("**/api/v1/sentry/alert-usage", (route) =>
    render(route, {
      available_minor: 5000,
      alert_reserved_minor: 0,
      alert_settled_minor: 100,
      alert_released_minor: 0,
      alert_refunded_minor: 0,
      monitor_reward_minor: 100,
      as_of,
    }),
  );
  await check(usage, "sentry", "Jita");
  const records = area.locator(".sentry-consumption-row");
  await expect(records).toHaveCount(2);
  const row = records.filter({ hasText: "Jita" });
  await expect(row).toContainText("−0.50");
  await expect(row).toContainText("+0.50");
  const btn = (name) => area.getByRole("button", { name, exact: true });
  await btn("更早记录").click();
  await expect(records).toHaveCount(1);
  await expect(records).toContainText("Amarr");
  await btn("监控奖励").click();
  await expect(records).toHaveCount(2);
  await expect(btn("更早记录")).toHaveCount(0);
  await btn("预警消费").click();
  await expect(records).toHaveCount(1);
  await expect(row).toContainText("+0.50");
  await expect(area.locator(".sentry-usage-summary")).toContainText("1.00");
  await usage.close();
  // Keep the list refresh pending to verify the mutation itself retains other keys.
  const keys = await open(390, 844, "member");
  const key = (id, name) => ({
    id, name, prefix: id, permissions: ["alert"], status: "active",
    version: 1, created_at: as_of, updated_at: as_of,
  });
  const keep = key("other", "另一把");
  const next = key("new", "更新后");
  let rotated = false;
  let resume;
  const pending = new Promise((resolve) => { resume = resolve; });
  await keys.route("**/api/v1/sentry/keys", async (route) => {
    if (rotated) await pending;
    return render(route, { items: [rotated ? next : key("old", "更新前"), keep] });
  });
  await keys.route("**/api/v1/sentry/keys/old/rotate", (route) => {
    rotated = true;
    return render(route, next);
  });
  try {
    await check(keys, "sentry", "另一把");
    const refreshed = keys.waitForResponse((res) => res.url().endsWith("/api/v1/sentry/keys"));
    await keys.getByRole("group", { name: "更新前" }).getByRole("button", { name: "更新密钥" }).click();
    await expect(keys.getByRole("group", { name: "更新后" })).toBeVisible();
    await expect(keys.getByRole("group", { name: "另一把" })).toBeVisible();
    resume();
    await refreshed;
  } finally {
    resume();
    await keys.close();
  }
  console.log("PASS rotating one demo key keeps the other key visible");
  console.log("PASS combined records, history cursor, filtered totals");
  const failed = await open(1920, 1080, "admin");
  const body = failed.locator("main").first();
  let block = true;
  await failed.route("**/api/v1/exchange/rewards?**", (route) =>
    block
      ? route.fulfill({
          status: 409,
          json: {
            error: { code: "conflict", message: "演示报价未加载" },
            request_id: "demo",
          },
        })
      : route.continue(),
  );
  await check(failed, "rewards", "巡航物资 7");
  await pick(failed, body, "上架状态", "未上架");
  await expect(
    body.getByRole("button", { name: "重试", exact: true }),
  ).toBeVisible();
  await expect(body).not.toContainText("暂无匹配奖励");
  block = false;
  await body.getByRole("button", { name: "重试", exact: true }).click();
  await expect(body).toContainText("巡航物资 7");
  await expect(body).toContainText("报价不完整");
  await expect(body).not.toContainText("巡航物资 1");
  await failed.close();
  console.log("PASS partial reward failure keeps filter and retries");
}
