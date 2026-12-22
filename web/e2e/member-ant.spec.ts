import { expect, test } from "@playwright/test";

for (const language of ["zh-CN", "en"] as const) {
  test(`member component preview shares the feedback draft (${language})`, async ({
    page,
    hasTouch,
  }) => {
    const en = language === "en";
    const label = en ? "Feedback type" : "反馈类型";
    const feature = en ? "Feature request" : "功能需求";
    const bug = en ? "Bug report" : "异常反馈";
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 1536, height: 720 });
    await page.goto(`/foundation.html?lang=${language}#/components`);
    await page
      .getByRole("button", { name: en ? "Forms & dialogs" : "表单与弹窗" })
      .click();
    await expect(page.locator("html")).toHaveAttribute(
      "data-prefers-color-scheme",
      "dark",
    );
    const select = page.getByRole("combobox", { name: label });
    await select.click();
    const selected = page.locator(
      ".ant-select-dropdown .ant-select-item-option-selected",
    );
    await expect(selected).toHaveCSS("box-shadow", /inset/);
    await expect(selected).toHaveCSS("min-height", "44px");
    await page
      .locator(".ant-select-dropdown")
      .getByText(feature, { exact: true })
      .click();
    await expect(page.locator(".ant-select")).toContainText(feature);
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).toHaveAttribute(
      "data-prefers-color-scheme",
      "light",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    const picker = page.getByRole("button", { name: label });
    await expect(picker).toHaveText(feature);
    await picker.click();
    const cancel = page.getByRole("button", { name: en ? "Cancel" : "取消" });
    await expect(cancel).toHaveCSS("min-height", "44px");
    await expect(
      page.locator(".adm-picker-view-column-item").first(),
    ).toHaveCSS("height", "44px");
    await cancel.click();
    await expect(picker).toHaveText(feature);
    await expect(page.locator(".adm-picker")).toBeHidden();
    await picker.click();
    const option = page
      .locator(".adm-picker-view-column-item")
      .filter({ hasText: bug });
    // The wheel subscribes to touch gestures on touch-capable devices.
    if (hasTouch) await option.tap();
    else await option.click();
    await expect(option).toHaveAttribute("data-selected", "true");
    await page.getByRole("button", { name: en ? "Confirm" : "确定" }).click();
    await expect(picker).toHaveText(bug);
    await expect(page.locator(".adm-picker")).toBeHidden();
    await page
      .getByRole("button", { name: en ? "Submit feedback" : "提交反馈" })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("combobox", { name: label })).toHaveText(bug);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
