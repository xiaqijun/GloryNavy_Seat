import { expect, test, type Locator } from "@playwright/test";

// Compare the rendered preview dropdown and the shared control in a dialog.
// A token being present on the root does not guarantee it won the cascade.
async function menuStyle(item: Locator) {
  return item.evaluate((element) => {
    const s = getComputedStyle(element);
    return {
      text: s.color,
      background: s.backgroundColor,
      font: s.fontFamily,
      size: s.fontSize,
      weight: s.fontWeight,
      padding: s.padding,
      radius: s.borderRadius,
      height: s.minHeight,
      frame: s.boxShadow,
    };
  });
}

test("member themes agree across desktop, phone and dialog portals", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1536, height: 720 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/foundation.html?lang=zh-CN#/components");
  await page.getByRole("button", { name: "表单与弹窗" }).click();
  const select = page.getByRole("combobox", { name: "反馈类型" });
  const item = page.locator(
    ".ant-select-dropdown .ant-select-item-option-selected",
  );
  for (const mode of ["dark", "light"] as const) {
    const dark = mode === "dark";
    await page.emulateMedia({ colorScheme: mode });
    await expect(page.locator("html")).toHaveAttribute(
      "data-prefers-color-scheme",
      mode,
    );
    await select.click();
    await expect(item).toHaveCSS(
      "color",
      dark ? "rgb(235, 195, 126)" : "rgb(131, 85, 18)",
    );
    await expect(item).toHaveCSS("box-shadow", /inset/);
    const desktop = await menuStyle(item);
    expect(desktop).toMatchObject({
      height: "44px",
      size: "14px",
      radius: "7px",
      padding: "8px 11px",
      weight: "600",
    });
    await select.press("ArrowDown");
    await expect(item).toHaveCSS("box-shadow", "none");
    await select.press("Escape");
    await page.getByRole("button", { name: "提交反馈" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("combobox", { name: "反馈类型" }).click();
    const checked = page.locator(".mn-select-menu:visible .ant-select-item-option-selected");
    await expect(checked).toBeVisible();
    await expect.poll(() => menuStyle(checked)).toEqual(desktop);
    await page.keyboard.press("Escape");
    await expect(checked).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "反馈类型" }).click();
    const wheel = page.locator(".adm-picker-view");
    await expect(wheel).toHaveCSS(
      "background-color",
      dark ? "rgb(27, 29, 33)" : "rgb(255, 255, 255)",
    );
    await expect(page.getByRole("button", { name: "取消" })).toHaveCSS(
      "color",
      desktop.text,
    );
    await expect(
      page.locator(".adm-picker-view-column-item").first(),
    ).toHaveCSS("height", desktop.height);
    await page.getByRole("button", { name: "取消" }).click();
    await expect(wheel).toBeHidden();
    await page.setViewportSize({ width: 1536, height: 720 });
  }
});
