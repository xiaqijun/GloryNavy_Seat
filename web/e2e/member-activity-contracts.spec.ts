import { expect, test } from "@playwright/test";

test("活动福利合同材料保留已加载记录，按游标重试并隔离搜索和角色", async ({
  page,
  hasTouch,
}) => {
  if (hasTouch) await page.setViewportSize({ width: 320, height: 720 });
  await page.addInitScript(() =>
    localStorage.setItem("glorynavy.locale", "zh-CN"),
  );
  await page.route("https://images.evetech.net/**", (route) => route.abort());

  const user = "00000000-0000-4000-8000-000000000001";
  const pilots = [
    { id: "123", name: "测试主角色" },
    { id: "456", name: "测试副角色" },
  ];
  const responses: Record<string, unknown> = {
    modules: ["system", "identity", "access", "eve", "welfare"].map((id) => ({
      id,
      version: "0.1.0",
      api_version: 1,
    })),
    "identity/session": {
      authenticated: true,
      member_preview: true,
      session: {
        user_id: user,
        character: pilots[0],
        csrf_token: "test",
        expires_at: "2099-01-01T00:00:00Z",
      },
    },
    "identity/characters": {
      characters: pilots.map((p, i) => ({
        ...p,
        status: "active",
        is_main: i === 0,
      })),
    },
    "access/me": {
      administrator: false,
      can_manage: false,
      can_manage_sync: false,
      site_roles: [],
      characters: [],
    },
    "welfare/context": {
      administrator: false,
      corporations: [
        {
          id: "10",
          name: "测试军团",
          can_manage: false,
          can_compensate: false,
        },
      ],
      characters: pilots.map((p) => ({
        ...p,
        account_id: user,
        corporation_id: "10",
      })),
      policies: [
        {
          corporation_id: "10",
          kind: "activity_1",
          version: "1",
          config: {
            enabled: true,
            project_name: "舰队摄影赛",
            rewards: { fittings: [], items: [], coins_minor: 125 },
          },
        },
      ],
    },
    "welfare/cases": { items: [], next_cursor: "" },
    "welfare/requests": { items: [], history: [], batches: [], next_cursor: "" },
  };

  const nobody = { id: "0", name: "", category: "character" };
  const contract = (id: string) => ({
    id,
    title: "物资交接 " + id,
    type: "item_exchange",
    status: "outstanding",
    availability: "private",
    for_corporation: false,
    issuer: { ...pilots[0], category: "character" },
    assignee: nobody,
    acceptor: nobody,
    start: nobody,
    end: nobody,
    price: "500000",
    reward: null,
    collateral: null,
    buyout: null,
    volume: "4250",
    days_to_complete: null,
    date_issued: "2026-01-01T08:00:00Z",
    date_expired: "2026-01-31T00:00:00Z",
    date_accepted: "",
    date_completed: "",
    checked_at: "2026-01-01T08:00:00Z",
  });
  const courier = {
    ...contract("9025"),
    title: "QA".repeat(48),
    type: "courier",
    price: "0.00",
    reward: "23456789.00",
  };
  const firstPage = [
    courier,
    ...Array.from({ length: 24 }, (_, i) => contract(String(9024 - i))),
  ];
  let failNextPage = true;
  const writes: string[] = [];
  const requests: { pilot: string; before: string; q: string }[] = [];
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    if (request.method() !== "GET") {
      writes.push(pathname);
      return route.abort();
    }
    const path = pathname.slice("/api/v1/".length);
    const pilot = /^eve\/contracts\/character\/(\d+)$/.exec(path)?.[1];
    if (!pilot) return route.fulfill({ json: { data: responses[path] ?? {} } });
    const before = searchParams.get("before") || "";
    const q = searchParams.get("q") || "";
    requests.push({ pilot, before, q });
    if (before === "9001" && failNextPage) {
      return route.fulfill({
        status: 503,
        json: { error: { code: "unavailable", message: "合同暂不可用" } },
      });
    }
    const data =
      pilot === "456"
        ? { items: [contract("7000")], next_cursor: "" }
        : q
          ? { items: firstPage.filter((c) => c.id === q), next_cursor: "" }
          : before === "9001"
            ? { items: [contract("9000")], next_cursor: "" }
            : { items: firstPage, next_cursor: "9001" };
    return route.fulfill({ json: { data } });
  });

  await page.goto("/member.html#/welfare");
  await page.getByRole("button", { name: "活动福利", exact: true }).click();
  await page.getByRole("button", { name: "申请", exact: true }).click();
  await expect(page).toHaveURL(/#\/requests\?.*new=activity/);
  const dialog = page.getByRole("dialog", { name: "活动福利", exact: true });
  await expect(dialog).toContainText("舰队摄影赛");
  await dialog.getByRole("button", { name: /合同材料/ }).click();
  const label = "合同材料（选填）";
  const field = dialog.getByRole("combobox", { name: label });
  const chosen = dialog.locator(".mn-select").filter({ hasText: /#\d+/ });
  const list = page.getByRole("listbox");
  const options = list.getByRole("option").filter({ hasText: /#\d+/ });
  const more = dialog.getByRole("button", { name: "加载更多", exact: true });
  const closeList = async (commit: boolean) => {
    if (hasTouch) {
      await page
        .getByRole("dialog", { name: label })
        .getByRole("button", { name: commit ? "确定" : "取消" })
        .click();
    } else if (!commit) {
      await page.keyboard.press("Escape");
    }
    await expect(list).toBeHidden();
  };

  await field.click();
  await expect(options).toHaveCount(25);
  await expect(options.first()).toContainText("23,456,789 ISK");
  await expect(options.last()).toContainText("#9001");
  await expect
    .poll(() =>
      list.evaluate((el) =>
        Math.max(
          el.scrollWidth - el.clientWidth,
          document.documentElement.scrollWidth - innerWidth,
        ),
      ),
    )
    .toBeLessThanOrEqual(1);

  await options.last().click();
  await closeList(true);
  await more.click();
  const retry = dialog.getByRole("button", { name: "重试", exact: true });
  await expect(retry).toBeVisible();
  await expect(chosen).toContainText("#9001");
  await field.click();
  await expect(options).toHaveCount(25);
  await expect(options.last()).toHaveAttribute("aria-selected", "true");
  await closeList(false);
  expect(requests.at(-1)).toEqual({ pilot: "123", before: "9001", q: "" });
  failNextPage = false;
  await retry.click();
  await expect(retry).toBeHidden();
  await expect(more).toBeHidden();
  await field.click();
  await expect(options).toHaveCount(26);
  await expect(options.last()).toContainText("#9000");
  await closeList(false);
  expect(requests.at(-1)).toEqual({ pilot: "123", before: "9001", q: "" });

  const search = dialog.getByRole("searchbox", { name: "搜索合同" });
  await search.fill("9005");
  await search.press("Enter");
  await field.click();
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText("#9005");
  expect(requests.at(-1)).toEqual({ pilot: "123", before: "", q: "9005" });
  await options.first().click();
  await closeList(true);
  await expect(chosen).toContainText("#9005");
  await dialog.getByRole("checkbox", { name: "测试副角色" }).check();
  await dialog.getByRole("checkbox", { name: "测试主角色" }).uncheck();
  await expect(chosen).toHaveCount(0);
  await expect(search).toHaveValue("");
  await field.click();
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText("#7000");
  await closeList(false);
  expect(requests.at(-1)).toEqual({ pilot: "456", before: "", q: "" });
  expect(writes).toEqual([]);
});
