import { expect, test, type Page } from "@playwright/test";
import { english } from "../src/lib/locales/en";

const desktop = { width: 1536, height: 720 };
const phone = { width: 320, height: 730 };

async function openForms(page: Page, touch: boolean, language = "zh-CN") {
  await page.setViewportSize(touch ? phone : desktop);
  await page.emulateMedia({ colorScheme: touch ? "light" : "dark" });
  await page.goto(`/foundation.html?lang=${language}#/components`);
  const tr = (label: string) => (language === "en" ? english[label] : label);
  await page
    .getByRole("button", { name: tr("表单与弹窗"), exact: true })
    .click();
  return tr;
}

test("multi-choice keeps drafts across searches and only applies explicit changes", async ({
  page,
  hasTouch,
}) => {
  const tr = await openForms(page, hasTouch, "en");
  const trigger = page
    .locator(".mn-example-fields")
    .getByRole("button", { name: tr("军团"), exact: true });
  await trigger.click();
  const panel = page.getByRole("dialog", { name: tr("军团") });
  const search = panel.getByRole("textbox");
  const first = panel.getByRole("checkbox", {
    name: "Glory Navy",
    exact: true,
  });
  await first.check();
  await search.fill("103");
  await expect(panel.getByRole("checkbox")).toHaveCount(1);
  await panel.getByRole("checkbox", { name: "Northwind" }).check();
  await search.fill("absent");
  await expect(panel.getByText(tr("没有匹配的选项"))).toBeVisible();
  await panel.getByRole("button", { name: tr("清除搜索") }).click();
  await expect(search).toBeFocused();
  await expect(first).toBeChecked();
  await expect(panel.getByRole("checkbox", { checked: true })).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(trigger).toContainText(tr("选择军团"));
  await trigger.click();
  await expect(first).not.toBeChecked();
  await first.press("Space");
  await page.setViewportSize(hasTouch ? desktop : phone);
  await expect(first).toBeChecked();
  await panel.getByRole("button", { name: tr("应用"), exact: true }).click();
  await expect(trigger).toBeFocused();
  await expect(trigger).toContainText("1 selected");
  await trigger.click();
  await panel.getByRole("button", { name: tr("清空选择") }).click();
  await panel.getByRole("button", { name: tr("取消"), exact: true }).click();
  await expect(trigger).toContainText("1 selected");
  await trigger.click();
  await first.uncheck();
  await panel.getByRole("button", { name: tr("应用"), exact: true }).click();
  await expect(trigger).toContainText(tr("选择军团"));
});

test("editable suggestions keep manual values and keyboard navigation distinct", async ({
  page,
  hasTouch,
}) => {
  await openForms(page, hasTouch);
  const field = page.getByRole("combobox", { name: "建制", exact: true });
  const list = page.getByRole("listbox");
  await field.fill("sci");
  await expect(list.getByRole("option")).toHaveCount(1);
  await expect(list).toBeInViewport({ ratio: 0.98 });
  await field.press("ArrowDown");
  await expect(field).toHaveAttribute("aria-activedescendant", /-0$/);
  await field.dispatchEvent("compositionstart");
  await field.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(field).toHaveValue("sci");
  await field.dispatchEvent("compositionend");
  await field.press("ArrowDown");
  await field.press("Enter");
  await expect(field).toHaveValue("Bravo");
  await expect(list).toBeHidden();
  await field.click();
  const selected = list.getByRole("option", { selected: true });
  await expect(selected).toContainText("Bravo");
  await expect(selected).not.toHaveCSS("box-shadow", "none");
  const alternative = list.getByRole("option", { name: /Alpha/ });
  if (hasTouch) await alternative.tap();
  else await alternative.click();
  await expect(field).toHaveValue("Alpha");
  await field.fill("临时建制");
  await expect(list.getByText("没有匹配的选项")).toBeVisible();
  await field.press("Escape");
  await expect(field).toBeFocused();
  await expect(list).toBeHidden();
  await expect(field).toHaveValue("临时建制");
  await field.click();
  await expect(list.getByRole("option", { selected: true })).toHaveCount(0);
  await field.press("Tab");
  await expect(list).toBeHidden();
});

test("native validation and a multiline draft survive a layout switch", async ({
  page,
  hasTouch,
}) => {
  await openForms(page, hasTouch);
  const amount = page.getByRole("spinbutton", { name: "PAP" });
  await amount.fill("1.5");
  expect(
    await amount.evaluate(
      (node: HTMLInputElement) => node.validity.stepMismatch,
    ),
  ).toBe(true);
  await amount.fill("0");
  expect(
    await amount.evaluate(
      (node: HTMLInputElement) => node.validity.rangeUnderflow,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "提交反馈" }).click();
  const modal = page.getByRole("dialog");
  const details = modal.getByLabel("详细描述");
  const draft = "第一行\nsecond line";
  await details.fill(draft);
  await expect(details).toHaveClass(/ant-input/);
  await expect(details).toHaveAttribute("maxlength", "6000");
  await page.setViewportSize(hasTouch ? desktop : phone);
  await expect(details).toBeFocused();
  await expect(details).toHaveValue(draft);
  await modal.getByRole("button", { name: "取消", exact: true }).click();
  const confirm = page.getByRole("alertdialog");
  await confirm.getByRole("button", { name: "取消", exact: true }).click();
  await expect(details).toHaveValue(draft);
  await page.keyboard.press("Escape");
  await confirm.getByRole("button", { name: "放弃修改" }).click();
  await page.getByRole("button", { name: "提交反馈" }).click();
  await expect(details).toHaveValue("");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
});
