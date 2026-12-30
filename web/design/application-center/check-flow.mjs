// Start preview.mjs first, then run node web/design/application-center/check-flow.mjs.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium, expect } from "@playwright/test";

const origin = "http://127.0.0.1:5311";
let browser;
before(async () => {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  browser = await chromium.launch({
    executablePath,
    channel:
      !executablePath && process.platform === "win32" ? "msedge" : undefined,
  });
});
after(() => browser?.close());

async function preview(t) {
  const page = await browser.newPage({
    viewport: { width: 1536, height: 760 },
    locale: "zh-CN",
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  const errors = [];
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (
      url.origin !== origin ||
      url.pathname.startsWith("/api/") ||
      request.method() !== "GET"
    ) {
      errors.push("Unexpected request outside the static prototype");
      return route.abort();
    }
    return route.continue();
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  const modal = page.locator(".ui-modal");
  const button = (name) => modal.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const open = async (query, heading) => {
    // Keep the same document and its in-memory records when switching tickets.
    await page.goto(origin + "/?lang=zh-CN#/requests?" + query);
    await modal.getByRole("heading", { name: heading, exact: true }).waitFor();
  };
  const finish = async (name) => {
    await click(name);
    await modal.waitFor({ state: "hidden" });
  };
  return { page, modal, button, click, open, finish };
}

test("换单时清除撤回确认，待发放补贴只能申请取消", async (t) => {
  const { open, click, button } = await preview(t);
  await open("detail=welfare-152", "PVP 补损 #152");
  await click("撤回申请");
  await expect(button("确认撤销")).toBeVisible();
  await open("detail=welfare-125", "超级航母补贴 #125");
  await expect(button("确认撤销")).toHaveCount(0);
  await expect(button("申请取消")).toBeEnabled();
});

test("取消撤回后保留补充说明", async (t) => {
  const { open, click, modal } = await preview(t);
  await open("detail=welfare-152", "PVP 补损 #152");
  const notes = modal.getByRole("textbox", { name: /补充说明/ });
  await notes.fill("本次作战指挥为青岚。");
  await click("撤回申请");
  await click("返回");
  await expect(notes).toHaveValue("本次作战指挥为青岚。");
});

test("活动部分失败后提交出借，仍只重试遗漏角色", async (t) => {
  const { open, finish, page, modal } = await preview(t);
  await open("new=activity", "活动福利");
  for (const name of ["Hajimi6", "Hajimi1", "Hajimi5"]) {
    await modal.getByRole("checkbox", { name }).check();
  }
  await finish("提交申请");
  const rows = page.getByRole("row").filter({ hasText: "周末集结" });
  const retry = page.getByRole("button", { name: "仅重试失败角色" });
  await expect(rows).toHaveCount(2);
  await expect(retry).toBeVisible();
  await open("new=contribution", "出借资金");
  await finish("提交出借");
  await expect(
    page.getByRole("row", { name: /出借资金.*待入金核验/ }),
  ).toBeVisible();
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(rows).toHaveCount(3);
  for (const name of ["Hajimi6", "Hajimi1", "Hajimi5"]) {
    await expect(rows.filter({ hasText: name })).toHaveCount(1);
  }
});

async function pledge(t) {
  const ui = await preview(t);
  const reopen = () => ui.open("detail=loan-34", "借款申请 #34");
  await reopen();
  await ui.click("物品抵押");
  await ui.finish("登记抵押物");
  await reopen();
  await expect(ui.modal).toContainText("待交付抵押物");
  return { ...ui, reopen };
}

test("抵押未交付时可以撤回或取消重选，取消后恢复缺口", async (t) => {
  const { click, finish, button, modal, reopen } = await pledge(t);
  await expect(button("撤回申请")).toBeEnabled();
  await click("取消待交付");
  await finish("确认取消");
  await reopen();
  await expect(button("物品抵押")).toBeEnabled();
  await expect(modal).toContainText("200,000,000 ISK");
  await expect(modal).not.toContainText("待交付抵押物");
});

test("抵押关联合同后不再提示交付", async (t) => {
  const { finish, modal, reopen } = await pledge(t);
  await finish("关联样例合同");
  await reopen();
  await expect(modal).toContainText("担保确认中");
  await expect(modal).not.toContainText("待交付抵押物");
});

test("出借详情展示接收角色和游戏内合同备注", async (t) => {
  const { open, modal } = await preview(t);
  await open("detail=contribution-47", "出借资金 #47");
  await expect(modal).toContainText("GNV-LOAN-DEPOSIT-47");
  await expect(modal).toContainText("接收角色");
});

test("撤销兑换后直接展示退款结果，同号补损不受影响", async (t) => {
  const { open, click, finish, modal } = await preview(t);
  await open("detail=exchange-152", "奖励兑换 #152");
  await click("撤销兑换");
  await finish("确认撤销");
  await open("detail=exchange-152", "奖励兑换 #152");
  await expect(modal).toContainText("已取消");
  await expect(modal).toContainText(/退回|退款|已退/);
  await expect(modal).toContainText("600 果壳币");
  await open("detail=welfare-152", "PVP 补损 #152");
  await expect(modal).toContainText("待补充");
});

for (const [kind, label, id] of [
  ["growth", "成长福利", 151],
  ["supercarrier", "超级航母补贴", 125],
  ["titan", "泰坦补贴", 119],
]) {
  test(label + "已占用资格时显示原单并禁用提交", async (t) => {
    const { open, modal, button } = await preview(t);
    await open("new=" + kind, label);
    await expect(modal).toContainText("#" + id);
    await expect(button("提交申请")).toBeDisabled();
  });
}

test("兑换最后八份后无法再兑，撤销后八份重新可用", async (t) => {
  const { page, open, modal, button, finish, click } = await preview(t);
  await page.clock.setFixedTime(new Date("2027-01-03T01:00:00+08:00"));
  const reward = () => open("new=exchange", "奖励兑换");
  const order = page.getByRole("row", { name: /奖励兑换.*救世级配装.*待发放/ });
  const copies = modal.getByRole("spinbutton");
  await reward();
  await copies.fill("8");
  await finish("确认兑换");
  await expect(order).toHaveCount(1);
  await reward();
  await expect(modal).toContainText(/可兑换\s*0/);
  if (await copies.isEnabled()) await copies.fill("8");
  await expect(button("确认兑换")).toBeDisabled();
  await page.keyboard.press("Escape");
  await order.getByRole("button", { name: /奖励兑换/ }).click();
  await expect(modal).toContainText(/EX-20270102-\d{6,}/);
  await click("撤销兑换");
  await finish("确认撤销");
  await expect(order).toHaveCount(0);
  await reward();
  await expect(modal).toContainText(/可兑换\s*8/);
  await copies.fill("8");
  await expect(button("确认兑换")).toBeEnabled();
});

test("军团补损拒绝全空格说明，返回上一步再进入保留草稿", async (t) => {
  const { open, modal, click } = await preview(t);
  await open("new=srp", "军团补损");
  const notes = modal.getByRole("textbox", { name: /申请说明/ });
  await notes.fill("   ");
  await click("提交申请");
  await expect(modal.getByRole("alert")).toContainText("请填写申请说明");
  await expect(notes).toBeFocused();
  await notes.fill("防御集结中损失。");
  await click("上一步");
  await click("军团补损");
  await expect(notes).toHaveValue("防御集结中损失。");
});

test("借款与担保办理保持精确到 1 ISK 的缺口", async (t) => {
  const { open, page, modal, finish } = await preview(t);
  await open("new=loan", "申请借款");
  const principal = modal.getByRole("textbox", { name: /借款金额/ });
  await principal.fill("1000000001");
  await principal.blur();
  await expect(principal).toHaveValue("1,000,000,001");
  await expect(modal).toContainText("200,000,001 ISK");
  await finish("提交申请");
  await page.getByRole("button", { name: "借款申请 #153" }).click();
  await expect(modal).toContainText("1,000,000,001 ISK");
  await expect(modal).toContainText("200,000,001 ISK");
  await expect(modal.getByRole("textbox", { name: /本次金额/ })).toHaveValue(
    "200,000,001",
  );
});

test("分次抵押不复用已交付资产，取消下一笔只恢复相应缺口", async (t) => {
  const { open, modal, click, finish } = await preview(t);
  const reopen = () => open("detail=loan-34", "借款申请 #34");
  const items = modal.getByRole("checkbox");
  const amount = modal.getByRole("textbox", { name: /本次金额/ });
  const memo = modal.locator(".ac-contract-note code");
  await reopen();
  await click("物品抵押");
  await expect(items).toHaveCount(2);
  await amount.fill("100000000");
  await finish("登记抵押物");
  await reopen();
  const ref = await memo.innerText();
  assert.match(ref, /^LNC-\d{8}-[A-F0-9]{32}$/);
  await finish("关联样例合同");
  await reopen();
  await click("物品抵押");
  await expect(items).toHaveCount(1);
  await expect(amount).toHaveValue("100,000,000");
  await finish("登记抵押物");
  await reopen();
  assert.notEqual(await memo.innerText(), ref);
  await click("取消待交付");
  await finish("确认取消");
  await reopen();
  await click("物品抵押");
  await expect(items).toHaveCount(1);
  await expect(amount).toHaveValue("100,000,000");
  await expect(modal).toContainText(ref);
});

test("八折估值不足时阻止登记，加选物品后可覆盖精确缺口", async (t) => {
  const { open, modal, click, finish, page } = await preview(t);
  await open("new=loan", "申请借款");
  await modal.getByRole("textbox", { name: /借款金额/ }).fill("1000000001");
  await finish("提交申请");
  await page.getByRole("button", { name: "借款申请 #153" }).click();
  await click("物品抵押");
  await click("登记抵押物");
  await expect(modal.getByRole("alert")).toContainText("抵押物折算后不足");
  await modal.getByRole("checkbox").last().check();
  await expect(modal).toContainText("300,000,000 ISK");
  await finish("登记抵押物");
  await open("detail=loan-153", "借款申请 #153");
  await expect(modal).toContainText("200,000,001 ISK");
  await click("撤回申请");
  await finish("确认撤销");
  await open("detail=loan-153", "借款申请 #153");
  await expect(modal).toContainText("已撤销");
  await expect(modal).not.toContainText("待交付抵押物");
});
