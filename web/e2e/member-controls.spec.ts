import { expect, test } from "@playwright/test";

test("member search, segmented filters, validation and status feedback", async ({
  page,
  hasTouch,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const desktop = { width: 1536, height: 720 };
  const phone = { width: 390, height: 844 };
  await page.setViewportSize(hasTouch ? phone : desktop);
  await page.emulateMedia({ colorScheme: hasTouch ? "light" : "dark" });
  await page.goto("/foundation.html?lang=zh-CN#/components");
  const search = page.getByRole("textbox", { name: "申请人、编号或物品" });
  await search.fill("没有这条记录 987654321");
  await expect(page.getByText("没有匹配的申请").first()).toBeVisible();
  await page.setViewportSize(hasTouch ? desktop : phone);
  await expect(search).toHaveValue("没有这条记录 987654321");
  await page.setViewportSize(hasTouch ? phone : desktop);
  await page.getByRole("button", { name: "清空搜索" }).click();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  const filters = page.getByRole("group", { name: "申请状态" });
  const next = filters.getByRole("button").nth(1);
  const edge = () =>
    next.evaluate((button) => getComputedStyle(button).borderInlineWidth);
  const rest = await edge();
  await next.hover();
  expect(await edge()).toBe(rest);
  await next.press("Space");
  await expect(next).toHaveAttribute("aria-pressed", "true");
  await expect(filters.getByRole("button", { pressed: true })).toHaveCount(1);
  await page.getByRole("button", { name: "表单与弹窗" }).click();
  await expect(page.getByRole("button", { name: "正在处理" })).toBeDisabled();
  await page.getByRole("button", { name: "提交反馈" }).click();
  const dialog = page.getByRole("dialog");
  const field = dialog.getByRole("textbox", { name: "标题" });
  const submit = dialog.getByRole("button", { name: "模拟提交" });
  await expect(submit).toHaveClass(hasTouch ? /adm-button/ : /ant-btn/);
  await expect(submit).toHaveAttribute("form", "mn-feedback");
  await expect(field).toHaveAttribute("maxlength", "80");
  await expect(field).toHaveAttribute("required", "");
  await submit.click();
  await expect(field).toBeFocused();
  await expect(field).toHaveAccessibleDescription("请填写标题");
  await field.fill("测试反馈");
  await expect(field).toHaveAttribute("aria-invalid", "false");
  await submit.click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "反馈与状态" }).click();
  const tags = page.locator(".mn-status");
  await expect(tags).toHaveCount(4);
  await expect(tags.first()).toHaveClass(hasTouch ? /adm-tag/ : /ant-tag/);
  await expect(tags.first()).toHaveText("待审批");
  await expect(tags.first()).toHaveCSS(
    "color",
    hasTouch ? "rgb(53, 54, 57)" : "rgb(228, 193, 132)",
  );
  expect(errors).toEqual([]);
});
