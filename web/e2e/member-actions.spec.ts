import { expect, test, type Page } from "@playwright/test";
import { english } from "../src/lib/locales/en";

const desktop = { width: 1536, height: 720 };
const phone = { width: 320, height: 730 };

async function openActions(page: Page, touch: boolean, lang = "zh-CN") {
  const tr = (label: string) => (lang === "en" ? english[label] : label);
  await page.setViewportSize(touch ? phone : desktop);
  await page.emulateMedia({ colorScheme: touch ? "light" : "dark" });
  await page.goto(`/foundation.html?lang=${lang}#/components`);
  await page
    .getByRole("button", { name: tr("表单与弹窗"), exact: true })
    .click();
  const panel = page.locator(".mn-action-example");
  const choice = (label: string) =>
    panel.getByRole("checkbox", { name: tr(label), exact: true });
  await panel.scrollIntoViewIfNeeded();
  return {
    panel,
    tr,
    toggle: panel.getByRole("switch", { name: tr("启用推送") }),
    all: choice("全选"),
    review: choice("待审批"),
    delivery: choice("待发放"),
    eve: panel.getByRole("radio", { name: tr("游戏内邮件") }),
    email: panel.getByRole("radio", { name: tr("邮箱推送") }),
    reset: panel.getByRole("button", { name: tr("重置") }),
    save: panel.getByRole("button", { name: tr("保存"), exact: true }),
    status: panel.getByRole("status"),
  };
}

test("mixed selection and the switch keep their native keyboard and disabled behavior", async ({
  page,
  hasTouch,
}) => {
  const { panel, all, delivery, review, toggle, save, eve, email, tr } =
    await openActions(page, hasTouch);
  await expect(all).toHaveClass(/ant-checkbox-input/);
  await expect(all).toBeChecked({ indeterminate: true });
  await expect(review).toBeChecked();
  await expect(delivery).not.toBeChecked();
  await expect(toggle).toBeChecked();
  await all.press("Space");
  await expect(all).toBeChecked();
  await expect(delivery).toBeChecked();
  await panel.getByText(tr("待审批"), { exact: true }).click();
  await expect(all).toBeChecked({ indeterminate: true });
  await delivery.uncheck();
  await expect(save).toBeDisabled();
  await panel.getByText(tr("启用推送"), { exact: true }).click();
  await expect(toggle).not.toBeChecked();
  await expect(review).toBeDisabled();
  await expect(email).toBeDisabled();
  await expect(save).toBeEnabled();
  await toggle.press("Space");
  await expect(toggle).toBeChecked();
  await expect(all).toBeEnabled();
  await expect(eve).toHaveClass(/ant-radio-input/);
  await eve.press("ArrowRight");
  await expect(email).toBeFocused();
  await expect(email).toBeChecked();
  await expect(panel.locator(".mn-check:has(input:focus-visible)")).toHaveCSS(
    "outline-style",
    "solid",
  );
  await expect(panel.locator(".ant-radio:has(input:focus-visible)")).toHaveCSS(
    "outline-style",
    "none",
  );
  await expect(eve).not.toBeChecked();
  await page.setViewportSize(hasTouch ? desktop : phone);
  await expect(email).toBeFocused();
  await expect(email).toBeChecked();
  await expect(save).toBeDisabled();
  await expect(
    panel.locator("label label, button button, button a, a button"),
  ).toHaveCount(0);
});

test("icon actions never submit, an external submit button targets the form on both layouts", async ({
  page,
  hasTouch,
}) => {
  const { panel, tr, all, reset, save, status } = await openActions(
    page,
    hasTouch,
    "en",
  );
  await expect(reset).toHaveAttribute("type", "button");
  await expect(reset).toHaveClass(/mn-button/);
  await expect(save).toHaveAttribute("type", "submit");
  await expect(save).toHaveClass(hasTouch ? /adm-button/ : /ant-btn/);
  await expect(save).toHaveAttribute(
    "form",
    (await panel.locator("form").getAttribute("id"))!,
  );
  await all.check();
  await reset.click();
  await expect(all).toBeChecked({ indeterminate: true });
  await expect(status).toBeEmpty();
  await save.click();
  await expect(status).toHaveText(tr("已保存"));
  await page.setViewportSize(hasTouch ? desktop : phone);
  await expect(save).toHaveClass(hasTouch ? /ant-btn/ : /adm-button/);
  await reset.press("Enter");
  await expect(status).toBeEmpty();
  await save.click();
  await expect(status).toHaveText(tr("已保存"));
  await page.setViewportSize(phone);
  // The media query replaces the desktop button. Scroll the mounted phone control.
  await expect(save).toHaveClass(/adm-button/);
  await save.evaluate((el) =>
    el.scrollIntoView({ block: "end", behavior: "instant" }),
  );
  await expect(
    save.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }),
  ).resolves.toBe(true);
  const boxes = await panel
    .locator("label.mn-check, button.mn-button")
    .evaluateAll((nodes) =>
      nodes.map((node) => {
        const { x, right, width, height } = node.getBoundingClientRect();
        return { x, right, width, height };
      }),
    );
  expect(boxes).toHaveLength(8);
  for (const box of boxes) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(phone.width);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
});
