// Run only against the local demo host. Access changes use its disposable database.
// Group links persist in the disposable demo DB. Dispatch and delivery settings are intercepted.
const button = (scope, name) =>
  scope.getByRole("button", { name, exact: true });
const denied = "当前身份无权查看该页面";
const fail = (route, message) =>
  route.fulfill({
    status: 409,
    json: { error: { code: "conflict", message }, request_id: "demo" },
  });

export async function checkMemberAdministration(open, check, expect) {
  const p = await open(1920, 1080, "admin");
  try {
    await checkRoles(p, open, check, expect);
    await checkSync(p, check, expect);
    await checkGroups(p, check, expect);
    await checkChannels(p, check, expect);
  } finally {
    await p.close();
  }
  await checkMobile(open, check, expect);
}

async function checkRoles(p, open, check, expect) {
  const main = p.locator("main").first();
  const role = "同步联调";
  await check(p, "access", "新建角色");
  const filter = p.getByLabel("搜索平台角色");
  await filter.fill("无此联调角色");
  await expect(main).toContainText("暂无符合条件的记录");
  await button(main, "重置筛选").click();
  await button(main, "新建角色").click();
  await p.locator("#role-name").fill(role);
  await main.getByText("ESI 同步管理", { exact: true }).click();
  await main.getByRole("tab", { name: "成员授权" }).click();
  await main.getByRole("tab", { name: "角色配置" }).click();
  await expect(p.locator("#role-name")).toHaveValue(role);
  await button(main, "保存角色").click();
  await button(main, "配置成员").click();
  await main.getByRole("button", { name: /Nova Lin/ }).click();
  await p.locator("#assignment-role").selectOption({ label: role });
  await button(main, "授予").click();
  const confirm = p.locator('[role="dialog"],[role="alertdialog"]').last();
  await button(confirm, "授予").click();
  const revoke = button(main, "撤销" + role);
  await expect(revoke).toBeVisible();
  const member = await open(390, 844, "member");
  await check(member, "sync", "同步任务");
  for (const path of ["system", "access", "community", "reminders"])
    await check(member, path, denied);
  await revoke.click();
  await button(confirm, "确认").click();
  await expect(revoke).toHaveCount(0);
  await member.reload();
  await check(member, "sync", denied);
  await member.close();
  await main.getByRole("tab", { name: "操作记录" }).click();
  await expect(main).toContainText("撤销角色");
  await expect(main).toContainText("授予角色");
  console.log(
    "PASS isolated role grant, sync-only access, revocation and audit",
  );
}

async function checkSync(p, check, expect) {
  const main = p.locator("main").first();
  const dialog = p.getByRole("dialog");
  await check(p, "sync", "同步服务暂不可用");
  const search = main.getByLabel("角色名或 ID");
  const retry = main.getByRole("button", { name: /^重试.+的/ });
  await expect(retry.first()).toBeDisabled();
  await search.fill("203");
  await main
    .getByRole("button", { name: /按状态筛选/ })
    .first()
    .click();
  await expect(p).toHaveURL(/search=203&state=idle/);
  await expect(search).toHaveValue("203");
  await main.locator("td .mn-link").first().click();
  await expect(dialog).toContainText("暂无运行记录");
  await p.keyboard.press("Escape");
  await search.fill("missing-stage-user");
  await button(main, "搜索").click();
  await expect(main).toContainText("暂无匹配的同步任务");
  await button(main, "重置筛选").click();
  await expect(search).toHaveValue("");
  await check(p, "sync?view=rate-limits", "暂无匹配的令牌桶");
  await check(p, "sync?view=tokens", "没有匹配的角色");
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await p.route(
    "**/api/v1/system/status",
    async (route) => {
      await gate;
      await route.fallback();
    },
    { times: 1 },
  );
  await check(p, "system", "同步服务暂不可用");
  await expect(main).toContainText("正在读取");
  release();
  await expect(main).toContainText("Tranquility");
  await expect(main).not.toContainText("暂无失败或受阻的同步任务");
  await check(p, "sync", "同步服务暂不可用");
  let failedDown = true,
    blockedReads = 0,
    retries = 0;
  const now = new Date().toISOString();
  await p.route("**/api/v1/eve/sync/targets?*", (route) => {
    const state = new URL(route.request().url()).searchParams.get("state");
    if (!state) return route.fallback();
    if (state === "failed" && failedDown) return fail(route, "联调读取失败");
    if (state === "blocked") blockedReads++;
    const blocked = state === "blocked";
    const target = {
      id: blocked ? "8" : "9",
      character_id: blocked ? "203" : "202",
      name: blocked ? "Stage Blocked" : "Stage Failed",
      resource: "profile",
      state,
      reason: blocked ? "reauthorize" : "network_error",
      freshness: "stale",
      last_attempt_at: now,
      last_success_at: null,
      content_updated_at: null,
      next_due_at: now,
    };
    return route.fulfill({
      json: { data: { targets: [target], available: true } },
    });
  });
  await p.route("**/api/v1/eve/sync/targets/*/retry", (route) => {
    retries++;
    return route.fulfill({
      status: 202,
      json: {
        data: {
          results: [{ target_id: "9", outcome: "deferred", next_due_at: now }],
        },
      },
    });
  });
  await p.reload();
  await check(p, "system", "Stage Blocked");
  await expect(main).toContainText("联调读取失败");
  await expect(main).not.toContainText("暂无失败或受阻的同步任务");
  failedDown = false;
  const reads = blockedReads;
  await button(main, "重试").click();
  await expect(main).toContainText("Stage Failed");
  expect(blockedReads).toBe(reads);
  await main.getByRole("link", { name: /Stage Blocked/ }).click();
  await expect(p).toHaveURL(/state=blocked&search=203/);
  await expect(retry.first()).toBeDisabled();
  await check(p, "sync?state=failed", "Stage Failed");
  await retry.first().click();
  await expect(
    p.getByText("已安排，将在可更新时重试", { exact: true }).first(),
  ).toBeVisible();
  expect(retries).toBe(1);
  console.log(
    "PASS filters, history, partial outage, recovery, linking and isolated retry",
  );
}

async function checkGroups(p, check, expect) {
  const main = p.locator("main").first();
  await check(p, "community", "添加群");
  const saveGroups = button(main, "保存配置");
  await button(main, "添加群").click();
  const first = main.locator('[id^="qq-group-openid-"]').last();
  await first.pressSequentially("12345");
  await expect(first).toHaveValue("12345");
  await expect(main).toContainText("不能使用数字群号");
  await expect(saveGroups).toBeDisabled();
  await first.clear();
  await first.pressSequentially("stage-openid");
  await expect(first).toHaveValue("stage-openid");
  await button(main, "添加群").click();
  await main.locator('[id^="qq-group-openid-"]').last().fill(" stage-openid ");
  await expect(main).toContainText("群 OpenID 不能重复");
  await expect(saveGroups).toBeDisabled();
  await button(main, "移除群配置").last().click();
  const invite = "https://qm.qq.com/q/StageOnly";
  const link = main.getByLabel("QQ 加群链接").last();
  await link.fill(invite);
  const response = p.waitForResponse((res) =>
    res.url().endsWith("/api/v1/community/qq/group/settings") &&
    res.request().method() === "PUT"
  );
  await saveGroups.click();
  expect((await response).status()).toBe(200);
  await expect(
    p.getByText("QQ 群配置已保存", { exact: true }).first(),
  ).toBeVisible();
  await p.reload();
  await expect(main.locator('[id^="qq-group-openid-"]').last()).toHaveValue("stage-openid");
  await expect(link).toHaveValue(invite);
  console.log("PASS QQ group validation, isolated save and persisted invitation link");
}

async function checkChannels(p, check, expect) {
  const main = p.locator("main").first();
  const dialog = p.getByRole("dialog");
  const now = new Date().toISOString();
  await check(p, "reminders", "暂无发送记录");
  const settings = button(main, "渠道设置");
  const save = button(dialog, "保存");
  await settings.click();
  await expect(dialog.getByLabel("启用推送")).toBeDisabled();
  await expect(button(dialog, "授权发信")).toBeDisabled();
  await p.keyboard.press("Escape");
  await check(p, "reminders?channel=email", "邮箱发送记录");
  await settings.click();
  await button(dialog, "全选").click();
  await dialog.getByLabel("启用推送").check();
  await expect(save).toBeDisabled();
  await expect(dialog.getByLabel("SMTP 授权码")).toHaveAttribute(
    "required",
    "",
  );
  await p.keyboard.press("Escape");

  // Keep delivery integrations offline. Read the event catalog from the demo API.
  const email = "stage@example.invalid";
  const scope = "**/api/v1/";
  const active = {
    "reminder/settings": {
      enabled: true,
      sender_id: "101",
      sender_name: "Aster Vale",
      status: "ready",
      characters: [{ id: "101", name: "Aster Vale", ready: true }],
      events: [
        "exchange_result",
        "loan_result",
        "structure_alert",
        "welfare_result",
      ],
    },
    "reminder/email/settings": {
      enabled: true,
      host: "smtp.example.invalid",
      port: 465,
      implicit_tls: true,
      username: email,
      sender: email,
      secret_configured: true,
      events: [
        "approval_pending",
        "authorization_expired",
        "collateral_pending",
        "contract_pending",
        "contribution_result",
        "exchange_result",
        "feedback_pending",
        "feedback_update",
        "guarantee_pending",
        "loan_due",
        "loan_funding",
        "loan_overdue",
        "loan_result",
        "sentry_alert",
        "structure_alert",
        "sync_anomaly",
        "welfare_result",
      ],
    },
    "community/qq/structure/settings": {
      enabled: true,
      corporation_id: "1001",
      corporation_name: "Stage Corp",
      group_openid: "demo-group",
      bot_ready: true,
      bot_changed: false,
    },
    "community/qq/bot/settings": {
      initialized: true,
      app_id: "100001",
      enabled: true,
      secret_configured: true,
    },
  };
  const writes = [];
  for (const [path, values] of Object.entries(active)) {
    let state;
    await p.route(scope + path, async (route) => {
      if (route.request().method() === "GET") {
        if (!state) {
          const response = await route.fetch();
          const { data } = await response.json();
          state = { ...data, ...values, revision: "4" };
        }
        if (path === "community/qq/structure/settings")
          state.bot_ready = active["community/qq/bot/settings"].enabled;
      } else {
        const { secret, ...update } = route.request().postDataJSON();
        writes.push([path, update.revision, !secret]);
        if (path === "reminder/settings" && writes.length === 1)
          return fail(route, "联调配置冲突");
        Object.assign(values, update);
        state = { ...state, ...update, revision: "5" };
      }
      return route.fulfill({ json: { data: state } });
    });
  }
  const statuses = ["failed", "unknown", "sent"];
  await p.route(scope + "reminder/email/deliveries", (route) =>
    route.fulfill({
      json: {
        data: statuses.map((state, i) => ({
          id: String(i + 1),
          recipient: email,
          event: "approval_pending",
          notice_count: 1,
          state,
          reason: i === 0 ? "context_changed" : "",
          created_at: now,
        })),
      },
    }),
  );
  let emailRetries = 0;
  await p.route(scope + "reminder/email/deliveries/*/retry", (route) => {
    emailRetries++;
    statuses[0] = "retry_requested";
    return route.fulfill({ json: { data: {} } });
  });
  await p.reload();
  await expect(main).toContainText("收件人或待办已变化");
  await expect(main).toContainText("结果待确认");
  await expect(main).toContainText("提醒类型 · 17");
  const retryMail = main.getByRole("button", { name: /重试发给/ });
  await expect(retryMail).toHaveCount(1);
  await retryMail.click();
  await expect(main).toContainText("等待重试");
  await expect(retryMail).toHaveCount(0);
  expect(emailRetries).toBe(1);
  await check(p, "reminders", "Aster Vale");
  await expect(main).toContainText("提醒类型 · 4");
  await settings.click();
  await button(dialog, "清空").click();
  await expect(save).toBeDisabled();
  await dialog.getByLabel("待审批提醒", { exact: true }).check();
  await save.click();
  await expect(dialog).toContainText("联调配置冲突");
  await expect(dialog.getByLabel("待审批提醒", { exact: true })).toBeChecked();
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(main).toContainText("提醒类型 · 1");
  await check(p, "reminders?channel=email", email);
  await settings.click();
  await dialog.getByLabel("SMTP 服务器").fill("changed.example.invalid");
  await expect(save).toBeDisabled();
  await expect(dialog).toContainText("请重新填写 SMTP 授权码");
  await dialog.getByLabel("SMTP 服务器").fill("smtp.example.invalid");
  await dialog.getByLabel("待审批提醒", { exact: true }).uncheck();
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(main).toContainText("提醒类型 · 16");
  await check(p, "reminders?channel=qq", "Stage Corp");
  await settings.click();
  await dialog.getByLabel("群 OpenID").fill("12345");
  await expect(save).toBeDisabled();
  await dialog.getByLabel("群 OpenID").fill("stage-updated");
  await save.click();
  await expect(dialog).toHaveCount(0);
  await main.getByRole("link", { name: /QQ 机器人/ }).click();
  await expect(p.locator("#qq-structure-group")).toHaveValue("stage-updated");
  await main
    .locator(".qq-bot-settings-card")
    .getByLabel("启用", { exact: true })
    .uncheck();
  await button(main, "保存 QQ 配置").click();
  await expect(main).toContainText("请先启用官方 QQ 机器人");
  expect(writes).toEqual(
    ["reminder/settings", ...Object.keys(active)].map((path) => [
      path,
      "4",
      true,
    ]),
  );
  console.log(
    "PASS channel conflicts, settings, retry policy and QQ bot refresh",
  );
}

async function checkMobile(open, check, expect) {
  const phone = await open(390, 844, "admin");
  const page = phone.locator("main").first();
  for (const [path, label] of [
    ["access", "新建角色"],
    ["sync", "同步服务暂不可用"],
    ["reminders", "暂无发送记录"],
    ["reminders?channel=email", "邮箱发送记录"],
    ["reminders?channel=qq", "QQ群发送记录"],
    ["community", "添加群"],
    ["system", "平台概览"],
  ]) {
    await check(phone, path, label);
    if (path.startsWith("reminders")) {
      await button(page, "渠道设置").click();
      const drawer = phone.getByRole("dialog");
      await expect(drawer).toBeVisible();
      await expect
        .poll(() => drawer.evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBeLessThanOrEqual(1);
      await phone.keyboard.press("Escape");
      await expect(drawer).toHaveCount(0);
    }
  }
  await phone.close();
  const officer = await open(390, 844, "officer");
  const requests = [];
  officer.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (
      /\/api\/v1\/(access\/roles|eve\/sync\/targets|reminder\/settings|community\/qq\/bot\/settings|system\/status)$/.test(
        path,
      )
    )
      requests.push(path);
  });
  for (const path of ["access", "sync", "reminders", "community", "system"])
    await check(officer, path, denied);
  expect(requests).toEqual([]);
  await officer.close();
  console.log("PASS admin mobile views and restricted officer");
}
