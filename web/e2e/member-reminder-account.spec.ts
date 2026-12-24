import { expect, test, type Page } from "@playwright/test";

async function mailFixture(page: Page, administrator = false) {
  await page.addInitScript(() =>
    localStorage.setItem("glorynavy.locale", "zh-CN"),
  );
  await page.route("https://images.evetech.net/**", (route) => route.abort());
  const character = { id: "101", name: "Pilot" };
  const account = {
    email: "",
    verified: false,
    enabled: false,
    revision: "1",
    pending_email: "",
  };
  const sender = {
    enabled: false,
    sender_id: "0",
    sender_name: "",
    status: "not_configured",
    revision: "1",
    characters: [],
    events: [],
    available_events: [],
  };
  const data: Record<string, unknown> = {
    modules: ["system", "identity", "eve", "access", "reminder"].map((id) => ({
      id,
      version: "0.1.0",
      api_version: 1,
    })),
    "identity/session": {
      authenticated: true,
      member_preview: true,
      session: {
        user_id: "00000000-0000-4000-8000-000000000001",
        character,
        csrf_token: "test",
        expires_at: "2099-01-01T00:00:00Z",
      },
    },
    "identity/characters": {
      characters: [{ ...character, status: "active", is_main: true }],
    },
    "eve/status": { configured: true, corporation_roles: false },
    "access/me": {
      administrator,
      can_manage: administrator,
      can_manage_sync: false,
      site_roles: [],
      characters: [],
    },
    "reminder/settings": sender,
    "reminder/deliveries": [],
    "reminder/email/settings": {
      enabled: false,
      host: "",
      port: 465,
      implicit_tls: true,
      username: "",
      sender: "",
      secret_configured: false,
      revision: "1",
      events: [],
      available_events: [],
    },
    "reminder/email/deliveries": [],
    "reminder/email/account": account,
  };
  const verified: string[] = [];
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice("/api/v1/".length);
    if (request.method() === "GET")
      return route.fulfill({ json: { data: data[path] } });
    expect(request.method()).toBe("POST");
    expect(request.headers()["x-csrf-token"]).toBe("test");
    if (path === "reminder/email/challenge") {
      const { address } = request.postDataJSON();
      if (address === "limited@example.com") {
        return route.fulfill({
          status: 429,
          json: { error: { message: "请稍后再发送验证码" } },
        });
      }
      account.pending_email = address;
      account.revision = String(Number(account.revision) + 1);
      return route.fulfill({ json: { data: { sent: true } } });
    }
    expect(path).toBe("reminder/email/verify");
    const { code } = request.postDataJSON();
    if (code !== "00123456") {
      return route.fulfill({
        status: 400,
        json: { error: { message: "验证码无效或已过期" } },
      });
    }
    verified.push(account.pending_email);
    account.email = account.pending_email;
    account.pending_email = "";
    account.verified = account.enabled = true;
    account.revision = String(Number(account.revision) + 1);
    return route.fulfill({ json: { data: account } });
  });
  return { verified, sender };
}

test("我的角色只验证当前待验证地址，换地址或重发时清空旧码", async ({
  page,
  hasTouch,
}) => {
  if (hasTouch) await page.setViewportSize({ width: 320, height: 720 });
  const { verified } = await mailFixture(page);
  await page.goto("/member.html#/account");
  const card = page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: "邮箱提醒" }) });
  const address = card.getByLabel("收件邮箱", { exact: true });
  const send = card.getByRole("button", { name: "发送验证码", exact: true });
  const code = card.getByLabel("邮箱验证码", { exact: true });
  const verify = card.getByRole("button", { name: "验证邮箱", exact: true });
  const error = card.getByRole("alert");
  const nextAddress = "long-address-".repeat(4) + "pilot@example.com";
  await verify.click();
  await address.fill("first@example.com");
  await send.click();
  await code.fill("00123456");
  await address.fill(nextAddress);
  await expect(code).toHaveCount(0);
  await expect(verify).toHaveCount(0);
  await send.click();
  await expect(code).toHaveValue("");
  await code.fill("11111111");
  await verify.click();
  await expect(error).toContainText("验证码无效");
  await send.click();
  await expect(code).toBeEnabled();
  await expect(code).toHaveValue("");
  await expect(error).toHaveCount(0);
  await page.reload();
  await expect(card.getByText(nextAddress, { exact: true })).toBeVisible();
  const sizes = hasTouch
    ? [
        [375, 812],
        [320, 720],
      ]
    : [
        [1280, 720],
        [1536, 760],
        [1920, 1080],
        [2560, 1440],
        [3840, 2160],
      ];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(
        () =>
          card.evaluate((node) => {
            const panel = node.closest(".lm-profile")!;
            return Math.max(
              node.scrollWidth - node.clientWidth,
              panel.scrollWidth - panel.clientWidth,
              innerWidth >= 1111 ? panel.clientWidth - node.offsetWidth : 0,
            );
          }),
        { message: "Email settings fit their column at " + width },
      )
      .toBeLessThanOrEqual(1);
  }
  await expect(verify).toBeDisabled();
  await card.getByRole("button", { name: "更换邮箱" }).click();
  await expect(address).toHaveValue(nextAddress);
  await address.fill("limited@example.com");
  await send.click();
  await expect(error).toContainText("请稍后再发送验证码");
  await expect(code).toHaveCount(0);
  await address.fill(nextAddress);
  await expect(error).toHaveCount(0);
  await code.fill("1234abcd");
  await expect(verify).toBeDisabled();
  await code.fill("00123456");
  await verify.click();
  await expect(card.getByText("已验证", { exact: true })).toBeVisible();
  await expect(code).toHaveCount(0);
  await expect(error).toHaveCount(0);
  expect(verified).toEqual([nextAddress]);
  expect(
    await card.evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
  ).toBe(true);
});

test("游戏内邮件区分未配置、需要授权和已就绪", async ({ page }) => {
  const { sender } = await mailFixture(page, true);
  await page.goto("/member.html#/reminders");
  const summary = page.getByRole("region", { name: "游戏内邮件" });
  const field = (label: string) =>
    summary
      .locator(".ma-channel-field")
      .filter({ hasText: label })
      .locator("b");
  await expect(field("发件角色")).toHaveText("未配置");
  await expect(field("当前状态")).toHaveText("未配置");
  sender.sender_id = "202";
  sender.status = "authorization_required";
  await page.reload();
  await expect(field("发件角色")).toHaveText("#202");
  await expect(field("当前状态")).toHaveText("需要授权发信");
  sender.sender_name = "Sender";
  sender.status = "ready";
  sender.enabled = true;
  await page.reload();
  await expect(field("发件角色")).toHaveText("Sender");
  await expect(field("当前状态")).toHaveText("已就绪");
});
