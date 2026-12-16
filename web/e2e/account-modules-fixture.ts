import type { Page } from "@playwright/test";

export async function mockAccountModules(page: Page) {
  await page.route("**/api/v1/modules", (route) =>
    route.fulfill({
      json: {
        data: ["system", "identity", "eve", "access", "community"].map(
          (id) => ({ id, api_version: 1, version: "0.1.0" }),
        ),
      },
    }),
  );
  await page.route("**/api/v1/access/me", (route) =>
    route.fulfill({
      json: { data: { administrator: false, site_roles: [], characters: [] } },
    }),
  );
  await page.route("**/api/v1/community/qq/group/options", (route) =>
    route.fulfill({ json: { data: { items: [] } } }),
  );
  await page.route("**/api/v1/community/qq/group/application", (route) =>
    route.fulfill({ json: { data: null } }),
  );
}
