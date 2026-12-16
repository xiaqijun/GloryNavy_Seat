// Run only on the isolated demo site. External requests never leave the browser.
const screens = [
  ["workspace", "常用入口"],
  ["approvals", "暂无符合条件的记录"],
  ["operations", "军团成员"],
  ["attendance", "活动出勤"],
  ["structures", "全部类型"],
  ["members", "清理规则"],
  ["fittings", "导入配置"],
  ["skills", "技能总览"],
  ["losses", "损失记录"],
  ["wallet", "数据统计"],
  ["contracts", "搜索合同"],
  ["appraisal", "从合同估价"],
  ["courier", "HA Logistics"],
  ["loans", "申请借款"],
  ["loans/operations", "贷款办理"],
  ["welfare", "福利项目"],
  ["exchange", "兑换记录"],
  ["rewards", "新增奖励"],
  ["lp", "NPC 军团"],
  ["sentry", "预警果壳币消费"],
  ["feedback", "奖励设置"],
  ["help", "登录与绑定角色"],
  ["access", "新建角色"],
  ["sync", "令牌桶"],
  ["community", "QQ 入群审批"],
  ["reminders", "渠道设置"],
  ["system", "平台概览"],
  ["account", "社区资料"],
];

export async function checkMemberParity(open, check, expect) {
  const page = await open(1920, 1080, "admin");
  page.setDefaultTimeout(8000);
  const main = page.locator("main").first();
  const buttonNamed = (name) => page.getByRole("button", { name, exact: true });
  const respond = (route, data) => route.fulfill({ json: { data } });
  const settings = "**/api/v1/community/qq/group/settings";
  const options = "**/api/v1/community/qq/group/options";
  const connection = "**/api/v1/sentry/connection";
  const groupA = { group_openid: "demo-A", label: "一队", enabled: true };
  const groupB = { group_openid: "demo-B", label: "二队", enabled: true };
  const invite = "https://qm.qq.com/q/ExampleInvite";
  const groupC = { group_openid: "demo-C", label: "三队", enabled: true };
  let groups = [groupA, groupB, groupC];
  let groupWrites = 0;
  let settingsRead = 0;
  let saved = null;
  await page.route(settings, (route) => {
    if (route.request().method() === "PUT") {
      groups = route.request().postDataJSON().items;
      groupWrites++;
    }
    return respond(route, { items: groups, initialized: true });
  });
  await page.route(options, (route) => respond(route, { items: groups }));
  await page.route(connection, (route) => {
    if (route.request().method() === "PUT") saved = route.request().postDataJSON();
    else if (++settingsRead === 1)
      return route.fulfill({ status: 404, json: { error: { message: "unavailable" } } });
    return respond(route, { origin: "https://demo.invalid", token_configured: true, revision: saved ? 2 : 1 });
  });
  let applied = "";
  await page.route("**/api/v1/community/qq/group/application*", (route) => {
    const request = route.request();
    const entry = { id: 14, qq_number: "990101", created_at: "2026-01-01T00:00:00Z", expires_at: "2099-01-01T00:00:00Z" };
    if (request.method() === "POST") {
      applied = request.postDataJSON().group_openid;
      return respond(route, { ...entry, status: "pending", group_openid: applied, code: "DEMO-ONLY" });
    }
    const group = new URL(request.url()).searchParams.get("group_openid");
    if (group === "demo-C")
      return route.fulfill({ status: 409, json: { error: { message: "演示群暂不可用" } } });
    return respond(route, group === "demo-B" ? { ...entry, id: 15, group_openid: group, status: "waiting_membership" } : null);
  });
  for (const [path, label] of screens) {
    await check(page, path, label);
    await expect(page).toHaveURL(new RegExp("#/" + path + "(?:[?].*)?$"));
    if (path === "workspace") {
      await buttonNamed("本月收支").click();
      const sheet = page.getByRole("dialog");
      await expect(sheet).toContainText("本月日均，不含转账");
      await expect(sheet).toContainText("本月净收支");
      await expect(sheet).toContainText("市场交易净额");
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
      await buttonNamed("隐藏金额").click();
      await buttonNamed("本月收支").click();
      await expect(sheet).toContainText("••••••");
      await expect(sheet.locator("dd")).toHaveText(Array(7).fill("••••••"));
      await page.keyboard.press("Escape");
      await buttonNamed("显示金额").click();
    }
    if (path === "sentry") {
      const dialog = page.getByRole("dialog");
      await buttonNamed("Sentry 接入设置").click();
      await expect(dialog).toContainText("当前服务版本不支持接入设置");
      await buttonNamed("重试").click();
      await expect(dialog).toContainText("https://demo.invalid");
      await buttonNamed("编辑接入设置").click();
      const host = dialog.getByLabel("Sentry 服务地址");
      await host.fill("https://other.invalid");
      await expect(buttonNamed("测试并保存")).toBeDisabled();
      await host.fill("https://demo.invalid");
      await buttonNamed("测试并保存").click();
      await expect(dialog).toHaveCount(0);
      expect(saved).toEqual({ origin: "https://demo.invalid", revision: 1 });
    }
    if (path === "community") {
      const url = main.getByLabel("QQ 加群链接").first();
      await url.fill("https://example.invalid/q/not-qq");
      await expect(buttonNamed("保存配置")).toBeDisabled();
      await url.fill(invite);
      await buttonNamed("保存配置").click();
      await expect.poll(() => groupWrites).toBe(1);
      await expect(main.getByLabel("QQ 加群链接").first()).toHaveValue(invite);
    }
  }
  const choose = async (name) => {
    await main.getByRole("combobox", { name: "申请加入 QQ 群" }).click();
    await page.getByRole("option", { name, exact: true }).click();
  };
  await page.route("**/api/v1/community/qq/challenge", (route) =>
    respond(route, { code: "DEMOONLY", expires_at: "2000-01-01T00:00:00Z" }));
  await buttonNamed("生成 QQ 绑定码").click();
  await expect(main).toContainText("绑定码已过期，请重新生成");
  await expect(main).not.toContainText("DEMOONLY");
  await choose("三队");
  await expect(main).toContainText("演示群暂不可用");
  await expect(buttonNamed("生成入群绑定码")).toHaveCount(0);
  await choose("一队");
  await buttonNamed("生成入群绑定码").click();
  await expect(main).toContainText("DEMO-ONLY");
  expect(applied).toBe("demo-A");
  await expect(main.getByRole("link", { name: "打开 QQ 申请入群" })).toHaveAttribute("href", invite);
  await choose("二队");
  await expect(main).toContainText("加入军团并同步后自动通过");
  await expect(main).not.toContainText("DEMO-ONLY");
  await expect(main.getByRole("link", { name: "打开 QQ 申请入群" })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, label] of screens) await check(page, path, label);
  await page.close();

  const mobile = await open(390, 844, "member");
  const pap = mobile.locator('.lm-stats a[href*="alliance-pap"]');
  const retained = {
    source: "alliance", month: new Date().toISOString().slice(0, 7),
    state: "error", complete: false, available: true, points: 9.5,
    last_synced_at: new Date().toISOString(), records_total: 1,
    characters: [{ character_id: 202, character_name: "Nova Lin", pap: 9.5 }],
    version: "1", can_manage: false,
  };
  let report = retained;
  await mobile.route("**/api/v1/attendance/alliance-pap", (route) => respond(route, report));
  await mobile.reload();
  await expect(pap).toContainText("联盟 PAP · 快照");
  await expect(pap).toContainText("9.5");
  await pap.click();
  await expect(mobile.locator("main").first()).toContainText("同步失败，显示上次成功数据");
  report = { ...retained, available: false, last_synced_at: null, records_total: 0, characters: [], points: 0 };
  await mobile.reload();
  await expect(mobile.locator("main").first()).toContainText("联盟 PAP 同步失败");
  await check(mobile, "workspace", "常用入口");
  await expect(pap.locator("b")).toHaveText("—");
  await expect(pap).not.toContainText("快照");
  report = { ...retained, complete: true, state: "ready" };
  await mobile.reload();
  await expect(pap).toContainText("9.5");
  await expect(pap).not.toContainText("快照");
  let reads = 0;
  await mobile.route(connection, (route) => { reads++; return route.abort(); });
  await check(mobile, "sentry", "预警果壳币消费");
  await expect(mobile.getByRole("button", { name: "Sentry 接入设置" })).toHaveCount(0);
  await check(mobile, "account", "社区资料");
  for (const path of ["members", "access", "community", "system", "reminders", "sync", "rewards", "operations", "approvals"]) {
    await check(mobile, path, "当前身份无权查看该页面");
    await expect(mobile).toHaveURL(new RegExp("#/" + path + "$"));
  }
  expect(reads).toBe(0);
  await mobile.close();
  console.log("PASS", screens.length, "member routes, invitation links, per-group status and Sentry settings");
}
