import { chromium, expect as makeExpect } from "@playwright/test";
import { checkMemberTrade } from "./member-trade-check.mjs";
import { checkMemberOrganization } from "./member-organization-check.mjs";
import { checkMemberOperations } from "./member-operations-check.mjs";
import { checkMemberAdministration } from "./member-administration-check.mjs";
import { checkMemberParity } from "./member-parity-check.mjs";
const base = "http://127.0.0.2:5210";
const expect = makeExpect.configure({ timeout: 15000 });
const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
    : process.platform === "win32"
      ? { channel: "msedge" }
      : {},
);
const errors = [];
const open = async (width, height, role) => {
  const p = await browser.newPage({
    viewport: { width, height },
    locale: "zh-CN",
  });
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("response", (r) => {
    if (
      r.status() >= 500 &&
      ![
        "/api/v1/courier/routes",
        "/api/v1/lp/catalog",
        "/api/v1/eve/public/corporation",
      ].includes(new URL(r.url()).pathname)
    )
      errors.push(new URL(r.url()).pathname + " " + r.status());
  });
  await p.route("**/*", (route) =>
    new URL(route.request().url()).origin === base
      ? route.continue()
      : route.abort(),
  );
  await p.goto(base + "/");
  await expect(p.locator("button")).toHaveCount(4);
  await expect(p.getByRole("heading")).toHaveText("选择角色");
  await p.keyboard.press("Tab");
  await expect(p.getByRole("button").first()).toBeFocused();
  const problem = await p.evaluate(
    () =>
      document.documentElement.scrollWidth > innerWidth + 1 ||
      [...document.querySelectorAll("button")].some((b) => b.offsetHeight < 44),
  );
  expect(problem).toBe(false);
  await p.locator('button[value="' + role + '"]').click();
  await expect(p).toHaveURL(base + "/member.html#/workspace");
  const main = p.locator("main").first();
  await expect(main).toContainText(
    role === "newbie" ? "请先补全 QQ 号与昵称" : "常用入口",
  );
  console.log("PASS", role, width, height);
  return p;
};
const check = async (p, path, label) => {
  await p.goto(base + "/member.html#/" + path);
  await expect(p.locator("main").first()).toContainText(label);
  await expect
    .poll(() =>
      p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    )
    .toBeLessThanOrEqual(1);
};
try {
  const [admin, member, officer, newbie] = await Promise.all([
    open(1920, 1080, "admin"),
    open(390, 844, "member"),
    open(375, 812, "officer"),
    open(320, 640, "newbie"),
  ]);
  await check(admin, "access", "福利专员");
  await check(admin, "structures", "GNV · 北辰");
  await check(admin, "feedback", "奖励设置");
  await check(officer, "approvals", "暂无符合条件的记录");
  await check(officer, "access", "当前身份无权查看该页面");
  await check(member, "wallet", "1,807,200,000");
  await check(member, "contracts", "月矿补给");
  await check(member, "feedback", "钱包增加日期筛选");
  await check(member, "exchange", "三钛合金补给");
  await expect(member.locator(".op-balance")).toContainText(/可用果壳币\s*50/);
  await check(admin, "loans", "累计放款本金");
  await check(
    member,
    "loans/operations?view=risk",
    "当前账号没有贷款风控配置权限",
  );
  await check(member, "loans", "贷款池开放");
  await expect(member.locator(".ms-loan")).not.toContainText("资金池余额");
  const loanDialog = member.getByRole("dialog");
  await member.getByRole("button", { name: "申请借款", exact: true }).click();
  await loanDialog.getByLabel("本金（ISK）").fill("1000000000.12");
  await loanDialog.getByRole("button", { name: "提交申请" }).click();
  const application = member
    .locator(".loan-cases-table tbody tr")
    .filter({ hasText: "待审核" });
  await application.getByRole("button", { name: "查看详情" }).click();
  await loanDialog.getByRole("button", { name: "找人担保" }).click();
  await expect(loanDialog.getByLabel("担保金额（ISK）")).toHaveValue("0.12");
  await loanDialog.getByRole("button", { name: "取消", exact: true }).click();
  await loanDialog.getByRole("button", { name: "撤销申请" }).click();
  await member.getByRole("button", { name: "确认撤销申请" }).click();
  await expect(member.locator(".loan-cases-table")).toContainText("已取消");
  await member.getByRole("button", { name: "出借资金", exact: true }).click();
  const amount = loanDialog.getByLabel("出借额度（ISK）");
  const lend = loanDialog.getByRole("button", { name: "提交出借" });
  await amount.fill("500000.01");
  await expect(lend).toBeDisabled();
  await amount.fill("500000");
  await lend.click();
  await member
    .locator(".loan-deposit-row")
    .filter({ hasText: "待入金核验" })
    .click();
  await expect(
    loanDialog.getByRole("textbox", { name: "支付金额 / ISK", exact: true }),
  ).toHaveValue("500000");
  await loanDialog.getByRole("button", { name: "取消出借" }).click();
  await expect(member.locator(".loan-deposit-list")).toContainText("已取消");
  console.log(
    "PASS loan permissions, excess, withdrawal, contribution and cancellation",
  );
  await check(member, "approvals", "当前身份无权查看该页面");
  await check(newbie, "feedback", "请先补全 QQ 号与昵称");
  await member.goto(base + "/wallet");
  await expect(member.locator("body")).toContainText("钱包");
  await member.goto(base + "/");
  await member.locator('button[value="officer"]').click();
  await check(member, "approvals", "暂无符合条件的记录");
  await check(member, "account", "Iris Moon");
  await member.getByRole("button", { name: "退出登录", exact: true }).click();
  await expect(member).toHaveURL(base + "/");
  await member.goto(base + "/member.html#/wallet");
  await expect(member.getByText("请先登录", { exact: true })).toBeVisible();
  await admin.goto(base + "/?lang=en");
  await expect(admin.getByRole("heading")).toHaveText("Select a character");
  await expect(
    admin.getByRole("button", { name: "Welfare officer" }),
  ).toBeVisible();
  await checkMemberTrade(open, check, expect);
  await checkMemberOrganization(open, check, expect);
  await checkMemberOperations(open, check, expect);
  await checkMemberAdministration(open, check, expect);
  await checkMemberParity(open, check, expect);
  expect(errors).toEqual([]);
  console.log(
    "PASS member wallet, feedback, shop, contracts, station, permissions, legacy, switch, logout and English",
  );
} finally {
  await browser.close();
}
