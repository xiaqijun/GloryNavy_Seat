import { expect, test } from "@playwright/test";

const wide = { width: 1536, height: 720 };
const narrow = { width: 390, height: 844 };

test("navigation moves focus without following links or entering hidden groups", async ({
  page,
  hasTouch,
}) => {
  await page.setViewportSize(hasTouch ? narrow : wide);
  await page.goto("/foundation.html?lang=zh-CN#/workspace");
  const main = page.locator("#member-main");
  const initial = page.url();
  if (hasTouch) {
    const tabs = page.locator(".mn-dock a");
    await tabs.first().press("ArrowRight");
    await expect(tabs.nth(1)).toBeFocused();
    await page.keyboard.press("End");
    await expect(tabs.last()).toBeFocused();
    await page.keyboard.press("Home");
    await expect(tabs.first()).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(tabs.first()).toHaveAttribute("aria-current", "page");
    expect(page.url()).toBe(initial);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#\/wallet$/);
    await expect(main).toBeFocused();
    return;
  }
  const nav = page.locator("#member-sidebar");
  const groups = nav.locator("button[aria-expanded]");
  const group = groups.first();
  await group.press("ArrowDown");
  await expect(groups.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(group).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(group).toHaveAttribute("aria-expanded", "true");
  await expect(group).toBeFocused();
  const first = nav.locator(".mn-nested:visible a").first();
  await page.keyboard.press("ArrowRight");
  await expect(first).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(group).toBeFocused();
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await group.press("Space");
  await page.keyboard.press("ArrowDown");
  await expect(first).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(group).toBeFocused();
  await page.keyboard.press("End");
  await expect(nav.locator("a:visible, button:visible").last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(nav.locator("a:visible, button:visible").first()).toBeFocused();
  expect(page.url()).toBe(initial);
});

test("navigation hands focus across breakpoints only when the focused bar disappears", async ({
  page,
}) => {
  await page.setViewportSize(wide);
  await page.goto("/foundation.html?lang=zh-CN#/workspace");
  const workspace = page.locator('.mn-side a[href="#/workspace"]');
  const dock = page.locator(".mn-dock");
  await workspace.focus();
  await page.setViewportSize(narrow);
  await expect(dock.locator('a[href="#/workspace"]')).toBeFocused();
  await page.setViewportSize(wide);
  await expect(workspace).toBeFocused();
  const trigger = page.locator(".lm-period .ui-select-trigger");
  await trigger.focus();
  await page.setViewportSize(narrow);
  await expect(trigger).toBeFocused();
  await page.setViewportSize(wide);
  await expect(trigger).toBeFocused();
});

test("calendar keeps drafts local, clamps calendar jumps and restores focus", async ({
  page,
  hasTouch,
}) => {
  await page.setViewportSize(hasTouch ? { width: 320, height: 680 } : wide);
  await page.clock.setFixedTime(new Date("2026-03-31T12:00:00"));
  await page.goto(
    "/foundation.html?lang=zh-CN#/wallet?from=2024-03-01&until=2024-03-31&keep=1",
  );
  const trigger = page.locator(".lm-period .ui-select-trigger");
  const initial = page.url();
  const menu = page.getByRole("dialog", { name: "统计周期" });
  const custom = menu.getByRole("button", { name: "自定义", exact: true });
  const active = menu.locator('.lm-period-days button[tabindex="0"]');
  const day = async (expected: string) => {
    await expect(active).toHaveCount(1);
    await expect(active).toHaveAccessibleName(expected);
    await expect(active).toBeFocused();
    await expect(active).toBeEnabled();
  };
  await trigger.press("ArrowDown");
  await expect(custom).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("button", { name: "近 7 天" })).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await active.focus();
  await day("2024-03-31");
  await expect
    .poll(() =>
      menu
        .locator(".lm-period-days button")
        .evaluateAll((buttons) =>
          buttons.every((b) => b.clientWidth >= 44 && b.clientHeight >= 44),
        ),
    )
    .toBe(true);
  await expect
    .poll(() =>
      menu.evaluate((panel) => {
        const bounds = panel.getBoundingClientRect();
        return (
          bounds.left >= 0 &&
          bounds.right <= innerWidth &&
          panel.scrollWidth <= panel.clientWidth
        );
      }),
    )
    .toBe(true);
  await page.keyboard.press("PageUp");
  await day("2024-02-29");
  await page.keyboard.press("Home");
  await day("2024-02-26");
  await page.keyboard.press("End");
  await day("2024-03-03");
  await page.keyboard.press("Shift+PageDown");
  await day("2025-03-03");
  await page.keyboard.press("Enter");
  await expect(menu.getByRole("button", { name: "应用" })).toBeDisabled();
  await page.keyboard.press("ArrowUp");
  await day("2025-02-24");
  await page.keyboard.press("Space");
  await expect(menu.getByLabel("开始日期")).toHaveValue("2025-02-24");
  await expect(menu.getByLabel("结束日期")).toHaveValue("2025-03-03");
  await page.emulateMedia({
    forcedColors: "active",
    colorScheme: hasTouch ? "dark" : "light",
  });
  await expect(active).toHaveAttribute("data-range", "edge");
  await expect(active).toHaveCSS("outline-style", "dashed");
  await expect(menu.locator('[data-range="inside"]').first()).toHaveCSS(
    "text-decoration-line",
    "underline",
  );
  await page.emulateMedia({ forcedColors: "none" });
  expect(page.url()).toBe(initial);
  await menu.getByRole("button", { name: "返回" }).click();
  await expect(custom).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  expect(page.url()).toBe(initial);
  await trigger.press("Enter");
  await custom.click();
  await expect(active).toHaveAccessibleName("2024-03-31");
  const start = menu.getByLabel("开始日期");
  const end = menu.getByLabel("结束日期");
  const marked = menu.locator(".lm-period-days [data-range]");
  const pressed = menu.locator('.lm-period-days [aria-pressed="true"]');
  const invalidDraft = async () => {
    await expect(menu.getByRole("alert")).toBeVisible();
    await expect(menu.getByRole("button", { name: "应用" })).toBeDisabled();
    await expect(marked).toHaveCount(0);
    await expect(pressed).toHaveCount(0);
    expect(page.url()).toBe(initial);
  };
  await start.fill("");
  await invalidDraft();
  await start.fill("2026-03-31");
  await invalidDraft();
  await end.fill("2026-04-02");
  await invalidDraft();
  await end.fill("2026-03-31");
  await expect(menu.getByRole("alert")).toHaveCount(0);
  await expect(marked).toHaveCount(1);
  await expect(pressed).toHaveCount(1);
  await active.press("ArrowRight");
  await day("2026-03-31");
  await expect(menu.getByRole("button", { name: "下个月" })).toBeDisabled();
  await active.press("Enter");
  await active.press("Enter");
  expect(page.url()).toBe(initial);
  await menu.getByRole("button", { name: "应用" }).click();
  await expect(trigger).toBeFocused();
  await expect(page).toHaveURL(/from=2026-03-31&until=2026-03-31&keep=1/);
  await expect(page.locator(".mn-trend circle")).toHaveCount(1);
  await expect(page.locator(".mn-dates span")).toHaveCount(1);
  await expect(page.locator(".mn-wallet")).not.toContainText("NaN");
  await page.goBack();
  await expect(trigger).toHaveAttribute("title", "2024-03-01 – 2024-03-31");
  await expect(page.locator(".mn-wallet")).toContainText("暂无记录");
});

test("sorting and focused records survive table/list swaps in both directions", async ({
  page,
  hasTouch,
}) => {
  await page.setViewportSize(hasTouch ? narrow : wide);
  await page.goto("/foundation.html?lang=zh-CN#/components");
  const table = page.getByRole("region", { name: "申请记录" });
  const amount = table.locator('[data-grid-sort="amount"]');
  const date = table.locator('[data-grid-sort="date"]');
  const rows = table.locator("[data-row-key]");
  const open = table.locator('[data-grid-action="open"]');
  await amount.press("ArrowRight");
  await expect(date).toBeFocused();
  await expect(date).toHaveAttribute("data-sorted", "true");
  await page.keyboard.press("Home");
  await expect(amount).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(rows.first()).toContainText("#23");
  const swap = async (mobile: boolean) => {
    await page.setViewportSize(mobile ? narrow : wide);
    await expect(table.getByRole(mobile ? "list" : "table")).toBeVisible();
    await expect(table.locator(".mn-grid [data-grid-sort]")).toHaveCount(2);
    if (mobile) {
      await expect(amount).toHaveAccessibleName("金额 / 物品 · 降序");
      await expect(amount).toHaveAttribute("aria-pressed", "true");
    } else {
      await expect(table.locator("th[aria-sort]")).toHaveCount(1);
      await expect(table.locator("th[aria-sort]")).toHaveAttribute(
        "aria-sort",
        "descending",
      );
    }
  };
  await swap(!hasTouch);
  await expect(amount).toBeFocused();
  await open.first().press("ArrowDown");
  await expect(open.nth(1)).toBeFocused();
  const id = await rows.nth(1).getAttribute("data-row-key");
  await swap(hasTouch);
  await expect(open.nth(1)).toBeFocused();
  await expect(rows.nth(1)).toHaveAttribute("data-row-key", id!);
  await page.keyboard.press("End");
  await expect(open.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(open.first()).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(open.first()).toBeFocused();
});
