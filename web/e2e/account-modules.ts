import type { Page } from "@playwright/test";

export async function mockAccountModules(page: Page) {
  await page.route("**/api/v1/modules", (route) => route.fulfill({
    json: { data: ["system", "identity", "eve", "access", "community"].map((id) => ({
      id, api_version: 1, version: "0.1.0",
    })) },
  }));
}
