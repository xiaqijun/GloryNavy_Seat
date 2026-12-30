import { expect, test, type Locator, type Page } from "@playwright/test";

const desktop = { width: 1536, height: 720 };
const phone = { width: 390, height: 844 };

async function checkBounds(surface: Locator, full: boolean) {
  await expect(surface).toBeVisible();
  // Recheck after the entrance transition, including the end of a drawer slide.
  await expect
    .poll(() =>
      surface.evaluate((node) => {
        const r = node.getBoundingClientRect();
        return (
          r.left >= -1 &&
          r.top >= -1 &&
          r.bottom <= innerHeight + 1 &&
          r.right <= innerWidth + 1 &&
          node.scrollWidth <= node.clientWidth + 1
        );
      }),
    )
    .toBe(true);
  if (full) {
    const { width, height } = surface.page().viewportSize()!;
    // The one-pixel containment check can pass just before the slide settles.
    await expect.poll(() => surface.boundingBox()).toEqual({
      x: expect.closeTo(0, 0),
      y: expect.closeTo(0, 0),
      width: expect.closeTo(width, 0),
      height: expect.closeTo(height, 0),
    });
  }
}

async function openEditor(page: Page, touch: boolean) {
  await page.setViewportSize(touch ? phone : desktop);
  await page.goto("/foundation.html?lang=zh-CN#/components");
  await page.getByRole("button", { name: "表单与弹窗" }).click();
  const opener = page.getByRole("button", { name: "提交反馈" });
  await opener.click();
  const modal = page.getByRole("dialog", { name: "提交反馈" });
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(modal.getByRole("heading", { name: "提交反馈" })).toBeFocused();
  await checkBounds(modal, touch);
  return { opener, modal };
}

test("discard is a separate safe confirmation and restores the editor or its opener", async ({
  page,
  hasTouch,
}) => {
  const { opener, modal } = await openEditor(page, hasTouch);
  const edit = modal.getByRole("textbox", { name: "标题" });
  await edit.fill("保留这份草稿");
  const dismiss = modal.getByRole("button", { name: "取消" });
  await dismiss.click();
  const confirm = page.getByRole("alertdialog", { name: "放弃未保存的修改？" });
  const cancel = confirm.getByRole("button", { name: "取消" });
  const discard = confirm.getByRole("button", { name: "放弃修改" });
  await expect(cancel).toBeFocused();
  await expect(discard).toHaveClass(hasTouch ? /adm-button/ : /ant-btn/);
  await expect(confirm).toHaveAccessibleDescription("关闭后将清空本次输入。");
  await checkBounds(confirm, false);
  await page.keyboard.press("Shift+Tab");
  await expect(discard).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(confirm).toBeHidden();
  await expect(dismiss).toBeFocused();
  await expect(edit).toHaveValue("保留这份草稿");
  await edit.focus();
  await page.keyboard.press("Escape");
  await expect(cancel).toBeFocused();
  await page.mouse.click(4, 4);
  await expect(confirm).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(edit).toBeFocused();
  await expect(edit).toHaveValue("保留这份草稿");
  await modal.getByRole("button", { name: "关闭" }).click();
  await discard.click();
  await expect(confirm).toBeHidden();
  await expect(modal).toBeHidden();
  await expect(opener).toBeFocused();
  await opener.click();
  await expect(edit).toHaveValue("");
});

test("form survives breakpoint changes, keeps the footer visible and scrolls only the body", async ({
  page,
  hasTouch,
}) => {
  const { modal, opener } = await openEditor(page, hasTouch);
  const field = modal.getByRole("textbox", { name: "标题" });
  await field.fill("窗口缩放");
  const sameField = await field.elementHandle();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(hasTouch ? desktop : { width: 320, height: 420 });
  await expect(field).toHaveValue("窗口缩放");
  expect(await sameField?.evaluate((element) => element.isConnected)).toBe(
    true,
  );
  await checkBounds(modal, !hasTouch);
  // Leave less than the intrinsic height of both fields, e.g. a soft keyboard.
  await page.setViewportSize({ width: 320, height: 260 });
  await checkBounds(modal, true);
  const header = modal.locator(".ui-modal-header");
  const footer = modal.locator(".ui-modal-footer");
  const body = modal.locator(".ui-modal-body");
  await expect(header).toBeInViewport({ ratio: 1 });
  await expect(footer).toBeInViewport({ ratio: 1 });
  expect(
    await body.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
      return node.scrollTop;
    }),
  ).toBeGreaterThan(0);
  await expect(header).toBeInViewport({ ratio: 1 });
  await expect(footer).toBeInViewport({ ratio: 1 });
  await modal.getByRole("button", { name: "模拟提交" }).click();
  await expect(modal).toBeHidden();
  await expect(opener).toBeFocused();
});

test("a slow first open traps focus and can be dismissed before the panel loads", async ({
  page,
  hasTouch,
}) => {
  await page.setViewportSize(hasTouch ? phone : desktop);
  await page.goto("/foundation.html?lang=zh-CN#/components");
  await page.getByRole("button", { name: "表单与弹窗" }).click();
  const opener = page.getByRole("button", { name: "提交反馈" });
  const chunk = /\/(?:desktop|phone)-overlay(?:-[^/]+\.js|\.tsx)(?:\?.*)?$/;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(chunk, async (route) => {
    await held;
    await route.continue();
  });
  const loading = page.getByRole("dialog", { name: "提交反馈" });
  try {
    await opener.click();
    const cancel = loading.getByRole("button", { name: "取消" });
    await expect(loading).toHaveAttribute("aria-busy", "true");
    await expect(cancel).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(cancel).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(loading).toBeHidden();
    await expect(opener).toBeFocused();
  } finally {
    release();
  }
  await page.waitForLoadState("networkidle");
  await expect(loading).toBeHidden();
  await opener.click();
  await expect(loading.getByRole("textbox", { name: "标题" })).toBeEditable();
  await expect(
    loading.getByRole("heading", { name: "提交反馈" }),
  ).toBeFocused();
});

test("record details open at the right on desktop and fill the phone viewport", async ({
  page,
  hasTouch,
}) => {
  const size = hasTouch ? phone : desktop;
  await page.setViewportSize(size);
  await page.goto("/foundation.html?lang=zh-CN#/components");
  const open = hasTouch
    ? page.locator(".mn-mobile-rows .mn-record:visible").first()
    : page.getByRole("button", { name: /查看记录/ }).first();
  await open.click();
  const dialog = page.getByRole("dialog", { name: /#\d+/ });
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(dialog.getByRole("heading").first()).toBeFocused();
  await expect(dialog.getByText("模拟数据", { exact: true })).toBeVisible();
  await checkBounds(dialog, hasTouch);
  if (!hasTouch) {
    await expect(page.locator(".ant-drawer-content-wrapper")).toHaveCSS(
      "transform",
      "none",
    );
  }
  const box = await dialog.boundingBox();
  expect(box?.width).toBeCloseTo(hasTouch ? size.width : 536, 0);
  expect(box?.height).toBeCloseTo(size.height, 0);
  // checkBounds allows a one-pixel margin during entry. Wait for the
  // slide to settle before asserting the final subpixel alignment.
  await expect
    .poll(() => dialog.evaluate((node) => node.getBoundingClientRect().right))
    .toBeCloseTo(size.width);
  const close = dialog.getByRole("button", { name: "关闭" });
  await expect(close).toBeVisible();
  expect((await close.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveCSS("animation-name", "none");
  if (hasTouch) await close.tap();
  else await page.mouse.click(4, 4);
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
});
