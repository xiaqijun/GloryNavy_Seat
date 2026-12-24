import { expect, test } from "@playwright/test";

test("searchable business filters preserve empty values and dismiss unfinished choices", async ({
  page,
  hasTouch,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize(
    hasTouch ? { width: 375, height: 767 } : { width: 1536, height: 720 },
  );
  await page.emulateMedia({
    colorScheme: hasTouch ? "light" : "dark",
    reducedMotion: "reduce",
  });
  await page.goto("/foundation.html?lang=zh-CN#/components");
  const trigger = page.getByRole("combobox", { name: "业务类型" });
  const field = page.locator(".mn-select.ui-select-trigger");
  const search = hasTouch
    ? page.getByRole("textbox", { name: "搜索业务类型" })
    : trigger;
  const list = page.getByRole("listbox");
  const sheet = page.locator(".mn-select-sheet");
  const confirm = sheet.getByRole("button", { name: "确定" });
  const open = async () => {
    await trigger.click();
    await expect(list).toBeVisible();
  };
  await open();
  await expect(list.getByRole("option", { selected: true })).toHaveText(
    "全部类型",
  );
  await search.fill("not-a-type");
  await expect(page.getByText("没有匹配的选项")).toBeVisible();
  if (hasTouch) await expect(confirm).toBeDisabled();
  await search.fill("   pvp   ");
  await expect(list.getByRole("option")).toHaveCount(1);
  if (hasTouch) {
    await list.getByRole("option").tap();
    await sheet.getByRole("button", { name: "取消" }).tap();
  } else {
    // Old selection and input share one box. Never paint both texts.
    await expect(field.locator(".mn-select-content")).toHaveCSS(
      "color",
      "rgba(0, 0, 0, 0)",
    );
    await search.dispatchEvent("keydown", {
      key: "Enter",
      keyCode: 229,
      isComposing: true,
    });
    await expect(list).toBeVisible();
    await search.press("Tab");
  }
  await expect(list).toBeHidden();
  await expect(field).toContainText("全部类型");
  await open();
  await expect(search).toHaveValue("");
  await search.fill("0");
  await expect(list.getByRole("option")).toHaveText("PVP 补损");
  if (hasTouch) {
    await list.getByRole("option").tap();
    await confirm.tap();
  } else {
    await search.press("Enter");
  }
  await expect(list).toBeHidden();
  await expect(field).toContainText("PVP 补损");
  await expect(trigger).toBeFocused();
  await open();
  await list.getByRole("option", { name: "全部类型" }).click();
  if (hasTouch) await confirm.click();
  await expect(field).toContainText("全部类型");
  await expect(list).toBeHidden();
  expect(errors).toEqual([]);
});

test("English selection sheets discard drafts when changing layout", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 767 });
  await page.goto("/foundation.html?lang=en#/components");
  const trigger = page.getByRole("combobox", { name: "Business type" });
  const sheet = page.getByRole("dialog", { name: "Business type" });
  const search = sheet.getByRole("textbox", { name: "Search Business type" });
  const field = page.locator(".mn-select");
  await trigger.click();
  await expect(sheet.getByRole("button", { name: "Cancel" })).toBeVisible();
  await search.fill("not-a-type");
  await expect(sheet.getByRole("status")).toHaveText("No matching options");
  await search.fill("pvp");
  await search.press("Shift+ArrowDown");
  await expect(search).toBeFocused();
  await search.press("Control+ArrowDown");
  await expect(search).toBeFocused();
  await search.press("ArrowDown");
  await expect(sheet.getByRole("listbox")).toBeFocused();
  await sheet.getByRole("option", { name: "PVP reimbursement" }).click();
  await page.setViewportSize({ width: 1536, height: 720 });
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeEnabled();
  await expect(field).toHaveCount(1);
  await expect(field).toHaveText("All types");
  await expect(page.locator("body")).not.toHaveCSS("pointer-events", "none");
  await page.setViewportSize({ width: 375, height: 767 });
  // Model a narrow, two-column settings form with a long English label.
  await page.addStyleTag({
    content: ".mn-select { max-inline-size: 124px !important }",
  });
  await trigger.click();
  await expect(search).toHaveValue("");
  await sheet.getByRole("option", { name: "PVP reimbursement" }).click();
  await sheet.getByRole("button", { name: "Confirm" }).click();
  await expect(field).toHaveText("PVP reimbursement");
  await expect(field).toHaveCSS("height", "44px");
  await expect(trigger).toHaveAccessibleDescription("PVP reimbursement");
  await trigger.click();
  await expect(sheet.getByRole("option", { selected: true })).toHaveText(
    "PVP reimbursement",
  );
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await page.setViewportSize({ width: 1536, height: 720 });
  await expect(trigger).toBeEnabled();
  await expect(field).toHaveText("PVP reimbursement");
});

test("select inside a form keeps the dialog, selected value and focus", async ({
  page,
  hasTouch,
}) => {
  await page.setViewportSize(
    hasTouch ? { width: 320, height: 672 } : { width: 1920, height: 1080 },
  );
  await page.goto("/foundation.html?lang=zh-CN#/components");
  await page.getByRole("button", { name: "表单与弹窗" }).click();
  await page.getByRole("button", { name: "提交反馈" }).click();
  const modal = page.getByRole("dialog", { name: "提交反馈" });
  const select = modal.getByRole("combobox", { name: "反馈类型" });
  const field = modal.locator(".mn-select");
  const edit = modal.getByRole("textbox", { name: "标题" });
  await edit.fill("保留草稿");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(edit).toHaveValue("保留草稿");
  await select.click();
  const layer = hasTouch
    ? page.locator(".mn-select-sheet")
    : page.getByRole("listbox");
  await expect(layer).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(layer).toBeHidden();
  await expect(select).toBeFocused();
  await expect(field).toHaveText("异常反馈");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(edit).toHaveValue("保留草稿");
  await select.click();
  if (hasTouch) {
    const wheel = page.getByRole("spinbutton", { name: "反馈类型" });
    await expect(wheel).toBeFocused();
    await wheel.press("ArrowDown");
    await expect(wheel).toHaveAttribute("aria-valuetext", "功能需求");
    await layer.getByRole("button", { name: "确定" }).tap();
  } else {
    await layer.getByRole("option", { name: "功能需求" }).click();
  }
  await expect(layer).toBeHidden();
  await expect(select).toBeFocused();
  await expect(field).toHaveText("功能需求");
  await expect(edit).toHaveValue("保留草稿");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
});
