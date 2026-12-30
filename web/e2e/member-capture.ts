import { test, type Page } from "@playwright/test";
import { copyFile, mkdir } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const checkout = fileURLToPath(new URL("../../", import.meta.url));

// Member review captures are opt-in. Keep the original in the test's output
// directory and only export a copy when the requested folder is outside Git.
export async function captureMemberPage(page: Page, filename: string) {
  const folder = process.env.SEAT_CAPTURE_DIR;
  if (!folder) return;

  const path = test.info().outputPath(filename);
  await page.screenshot({ path, animations: "disabled", scale: "css" });

  const fromCheckout = relative(checkout, folder);
  if (
    isAbsolute(fromCheckout) ||
    fromCheckout === ".." ||
    fromCheckout.startsWith(".." + sep)
  ) {
    await mkdir(folder, { recursive: true });
    await copyFile(path, join(folder, filename));
  }
}
