import { expect, test } from "@playwright/test";

test("table and compact list share sorting, pagination, search and loading state", async ({
  page,
  hasTouch,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const renderers = new Set<string>();
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    const chunk = /\/(desktop-table|phone-list)(?:-[^/]+)?\.(?:js|tsx)$/.exec(
      path,
    );
    if (chunk) renderers.add(chunk[1]);
  });
  const desktop = { width: 1536, height: 720 },
    phone = { width: 390, height: 844 };
  await page.setViewportSize(hasTouch ? phone : desktop);
  await page.emulateMedia({
    colorScheme: hasTouch ? "light" : "dark",
    reducedMotion: "reduce",
  });
  await page.goto("/foundation.html?lang=zh-CN#/components");
  const region = page.getByRole("region", { name: "申请记录" });
  const table = region.getByRole("table", { name: "申请记录" });
  const list = region.getByRole("list", { name: "申请记录" });
  const items = region.locator(
    "tbody > tr.ant-table-row, .mn-mobile-rows > li",
  );
  const next = region.getByRole("button", { name: "下一页", exact: true });
  const back = region.getByRole("button", { name: "上一页", exact: true });
  const footer = region.locator("footer");
  const amount = region.getByRole("button", { name: /金额 \/ 物品/ });
  await expect(hasTouch ? list : table).toBeVisible();
  await expect(
    region.locator(hasTouch ? "table" : ".mn-mobile-rows"),
  ).toHaveCount(0);
  await expect(items).toHaveCount(7);
  await expect(items.first()).toContainText("#152");
  expect([...renderers]).toEqual([hasTouch ? "phone-list" : "desktop-table"]);
  await expect(footer).toContainText("1–7 / 15 条");
  await expect(back).toBeDisabled();
  const bounds = () =>
    region.evaluate((node) => {
      const { width, height } = node.getBoundingClientRect();
      return [
        width,
        height,
        node.querySelector("footer")!.getBoundingClientRect().top,
      ];
    });
  const full = await bounds();
  if (!hasTouch) {
    await expect(
      table.getByRole("columnheader", { name: "提交时间" }),
    ).toHaveAttribute("aria-sort", "descending");
    expect(
      await region
        .locator(".mn-scroll")
        .evaluate((el) => el.scrollHeight - el.clientHeight),
    ).toBeLessThanOrEqual(1);
  } else {
    await expect(list.getByRole("button")).toHaveCount(7);
    await expect(
      region.getByRole("button", { name: "提交时间 · 降序" }),
    ).toHaveAttribute("aria-pressed", "true");
  }
  await next.click();
  await expect(footer).toContainText("8–14 / 15 条");
  await next.click();
  await expect(footer).toContainText("15–15 / 15 条");
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText("#140");
  await expect(next).toBeDisabled();
  if (!hasTouch) expect(await bounds()).toEqual(full);

  await back.click();
  await expect(items.first()).toContainText("#201");
  await amount.press("Enter");
  await expect(items.first()).toContainText("#23");
  await expect(back).toBeDisabled();
  await amount.click();
  await expect(items.first()).toContainText("#131");
  await expect(items.first()).toContainText("启航礼包");
  if (hasTouch) await expect(amount).toHaveAccessibleName("金额 / 物品 · 升序");
  else
    await expect(
      table.getByRole("columnheader", { name: "金额 / 物品" }),
    ).toHaveAttribute("aria-sort", "ascending");

  await page.getByRole("button", { name: "刷新", exact: true }).click();
  await expect(region).toHaveAttribute("aria-busy", "true");
  await expect(next).toBeDisabled();
  await expect(amount).toBeDisabled();
  await expect(items).toHaveCount(7);
  await expect(region).toHaveAttribute("aria-busy", "false");
  await expect(next).toBeEnabled();
  await next.click();
  const first = await items.first().innerText();
  await page.setViewportSize(hasTouch ? desktop : phone);
  await expect(hasTouch ? table : list).toBeVisible();
  expect(renderers.size).toBe(2);
  await expect(
    region.locator(hasTouch ? ".mn-mobile-rows" : "table"),
  ).toHaveCount(0);
  await expect(footer).toContainText("8–14 / 15 条");
  await expect(items.first()).toContainText(first.match(/#\d+/)![0]);
  await page.setViewportSize(hasTouch ? phone : desktop);
  await expect(hasTouch ? list : table).toBeVisible();
  const search = page.getByRole("textbox", { name: "申请人、编号或物品" });
  await search.fill("no-matches");
  await expect(region.getByText("没有匹配的申请")).toBeVisible();
  await expect(items).toHaveCount(0);
  await expect(region.getByRole("navigation")).toHaveCount(0);
  if (!hasTouch) expect(await bounds()).toEqual(full);
  await region.getByRole("button", { name: "重置筛选" }).click();
  await expect(search).toHaveValue("");
  await expect(footer).toContainText("1–7 / 15 条");
  await expect(items.first()).toContainText("#131");
  expect(errors).toEqual([]);
});

test("the available column controls layout and keeps the last action reachable", async ({
  page,
  hasTouch,
}) => {
  await page.emulateMedia({
    reducedMotion: "reduce",
    colorScheme: hasTouch ? "dark" : "light",
  });
  await page.goto("/foundation.html?lang=en#/components");
  const region = page.locator(".mn-table");
  for (const [width, height, compact] of [
    [1920, 1080, false],
    [710, 750, true],
    [320, 640, true],
    [375, 780, true],
    [1536, 720, false],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(
      region.locator(
        compact ? ".mn-mobile-rows > li" : "tbody > tr.ant-table-row",
      ),
    ).toHaveCount(7);
    await expect(
      region.locator(compact ? "table" : ".mn-mobile-rows"),
    ).toHaveCount(0);
    const next = region.locator("nav button").last();
    await next.scrollIntoViewIfNeeded();
    await expect(next).toBeInViewport({ ratio: 0.99 });
    await next.click({ trial: true, timeout: 4000 });
    expect(
      await region.evaluate((root) => {
        const scroll = root.querySelector(".mn-scroll")!;
        return Math.max(
          document.documentElement.scrollWidth - innerWidth,
          root.scrollWidth - root.clientWidth,
          scroll.scrollWidth - scroll.clientWidth,
        );
      }),
    ).toBeLessThanOrEqual(1);
  }
});

test("a short desktop panel pins column labels and starts the next page at the top", async ({
  page,
  hasTouch,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.emulateMedia({ colorScheme: hasTouch ? "light" : "dark" });
  await page.goto("/foundation.html?lang=zh-CN#/components");
  const region = page.getByRole("region", { name: "申请记录" });
  await expect(region.locator("tbody tr.ant-table-row")).toHaveCount(7);
  // A list can have less space when another filter row is expanded.
  await page.addStyleTag({
    content: ".mn-gallery .mn-table { flex: none; height: 320px; }",
  });
  const scroll = region.locator(".mn-scroll");
  const header = region.getByRole("columnheader").first();
  const top = () => header.evaluate((node) => node.getBoundingClientRect().top);
  const expected = await top();
  await scroll.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  expect(await scroll.evaluate((node) => node.scrollTop)).toBeGreaterThan(100);
  expect(await top()).toBeCloseTo(expected, 0);
  await region.getByRole("button", { name: "下一页" }).click();
  await expect(region.locator("footer")).toContainText("8–14 / 15 条");
  await expect.poll(() => scroll.evaluate((node) => node.scrollTop)).toBe(0);
  await expect(region.locator("tbody tr.ant-table-row").first()).toBeInViewport(
    { ratio: 0.99 },
  );
});
