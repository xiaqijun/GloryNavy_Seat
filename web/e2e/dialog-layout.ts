import { expect, test, type Page } from "@playwright/test";

export async function captureDialogLayout(
  page: Page,
  title: string,
  name: string,
) {
  const dialog = page.getByRole("dialog", { name: title, exact: true });
  await expect(dialog).toBeVisible();
  for (const width of [1440, 375, 320]) {
    await page.setViewportSize({ width, height: 720 });
    await expect
      .poll(() => dialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
      .toBe(true);
    await expect(
      dialog.getByRole("button", { name: /^(取消|Cancel)$/ }),
    ).toBeInViewport();
    await page.screenshot({ path: test.info().outputPath(`${name}-${width}.png`) });
  }
}
