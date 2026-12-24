import { expect, test, type Page } from "@playwright/test";

async function openTrade(page: Page, path: "appraisal" | "courier") {
  const pilot = { id: "123", name: "Pilot" };
  const data: Record<string, unknown> = {
    modules: ["system", "identity", "access", "eve", "market", "courier"].map(
      (id) => ({ id, version: "0.1.0", api_version: 1 }),
    ),
    "identity/session": {
      authenticated: true,
      member_preview: true,
      session: {
        user_id: "00000000-0000-4000-8000-000000000001",
        character: pilot,
        csrf_token: "test",
        expires_at: "2099-01-01T00:00:00Z",
      },
    },
    "identity/characters": {
      characters: [{ ...pilot, status: "active", is_main: true }],
    },
    "access/me": { administrator: false, site_roles: [], characters: [] },
    "market/settings": {
      settings: { ratio_bps: 8000, version: 1 },
      administrator: false,
    },
    "courier/routes": {
      routes: [],
      location_categories: {},
      fetched_at: "2026-12-01T00:00:00Z",
    },
    "eve/contracts/owners": { owners: [{ ...pilot, kind: "character" }] },
  };
  const writes: string[] = [];
  await page.addInitScript(() =>
    localStorage.setItem("glorynavy.locale", "zh-CN"),
  );
  await page.route("https://images.evetech.net/**", (route) => route.abort());
  await page.route("**/api/v1/**", (route) => {
    const req = route.request();
    const key = new URL(req.url()).pathname.slice("/api/v1/".length);
    if (req.method() === "POST") writes.push(key);
    return route.fulfill({ json: { data: data[key] ?? {} } });
  });
  await page.goto("/member.html#/" + path);
  return writes;
}

function offer(id: string, type = "item_exchange") {
  const entity = { id: "0", name: "", category: "" };
  return {
    id,
    type,
    title: "物资 " + id,
    status: "outstanding",
    availability: "private",
    for_corporation: false,
    issuer: { ...entity, id: "123", name: "Pilot" },
    assignee: entity,
    acceptor: entity,
    start: entity,
    end: entity,
    price: "100000",
    reward: null,
    collateral: null,
    buyout: null,
    volume: null,
    days_to_complete: null,
    date_issued: "2026-10-01T00:00:00Z",
    date_expired: "2099-01-01T00:00:00Z",
    date_accepted: "",
    date_completed: "",
    checked_at: "2026-10-01T00:00:00Z",
  };
}

for (const path of ["appraisal", "courier"] as const) {
  test(
    path + " preserves pasted text and blocks oversized lists",
    async ({ page }) => {
      const writes = await openTrade(page, path);
      const field = page.getByRole("textbox", {
        name: "物品清单",
        exact: true,
      });
      const submit = page.getByRole("button", { name: "估价", exact: true });
      // Exercise the clipboard path without reading or writing the OS clipboard.
      // The selected word alone should be replaced and CRLF should count once.
      await field.fill("start-replace-end");
      const pasted = await field.evaluate((el) => {
        const input = el as HTMLTextAreaElement;
        input.focus();
        input.setSelectionRange(6, 13);
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", Array(5001).fill("A").join("\r\n"));
        const event = new ClipboardEvent("paste", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        });
        input.dispatchEvent(event);
        return [
          event.defaultPrevented,
          input.selectionStart,
          input.selectionEnd,
        ];
      });
      const end = 6 + 5001 * 2 - 1;
      expect(pasted).toEqual([true, end, end]);
      expect(
        (await field.inputValue()) ===
          "start-" + Array(5001).fill("A").join("\n") + "-end",
      ).toBe(true);
      await expect(submit).toBeDisabled();
      await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(
        page
          .getByRole("alert")
          .filter({ hasText: path === "courier" ? "5,000 行" : "100 行" }),
      ).toBeVisible();
      const tooBig =
        path === "appraisal"
          ? [Array(100).fill("中".repeat(110)).join("\n"), "A".repeat(32769)]
          : ["A".repeat(100001)];
      for (const list of tooBig) {
        await field.fill(list);
        expect((await field.inputValue()) === list).toBe(true);
        await expect(field).toHaveAttribute("aria-invalid", "true");
        await expect(
          page.getByRole("alert").filter({ hasText: "物品清单不能超过" }),
        ).toBeVisible();
        await expect(submit).toBeDisabled();
      }
      await field.fill("三钛合金\t1");
      await expect(submit).toBeEnabled();
      await expect(
        page.getByRole("alert").filter({ hasText: "物品清单不能超过" }),
      ).toHaveCount(0);
      expect(writes).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    },
  );

  test(
    path + " contract paging retains selection on 503 and clears it on 403",
    async ({ page }) => {
      await openTrade(page, path);
      const cursors: string[] = [];
      let down = true;
      await page.route("**/api/v1/eve/contracts/character/123?**", (route) => {
        const before =
          new URL(route.request().url()).searchParams.get("before") || "";
        cursors.push(before);
        if (before === "60" || (before === "70" && down)) {
          const denied = before === "60";
          return route.fulfill({
            status: denied ? 403 : 503,
            json: { error: { message: denied ? "无法访问" : "服务暂不可用" } },
          });
        }
        const data = !before
          ? { items: [offer("89", "courier")], next_cursor: "80" }
          : before === "80"
            ? { items: [offer("79")], next_cursor: "70" }
            : { items: [offer("69")], next_cursor: "60" };
        return route.fulfill({ json: { data } });
      });
      await page
        .getByRole("button", { name: "从合同估价", exact: true })
        .click();
      const picker = page.getByRole("dialog");
      const more = picker.getByRole("button", { name: "加载更多" });
      const items = picker.getByRole("radio");
      await expect(more).toBeVisible();
      await expect(picker.getByText("当前没有可选合同")).toHaveCount(0);
      await more.click();
      await items.check();
      await more.click();
      const retry = picker.getByRole("button", { name: "重试" });
      await expect(retry).toBeVisible({ timeout: 15000 });
      await expect(items).toBeChecked();
      down = false;
      const attempts = cursors.length;
      await retry.click();
      await expect(items).toHaveCount(2);
      expect(cursors.slice(attempts)).toEqual(["70"]);
      await expect(items.first()).toBeChecked();
      await expect(picker.getByRole("alert")).toHaveCount(0);
      await more.click();
      await expect(picker.getByRole("alert")).toContainText("无法访问", {
        timeout: 15000,
      });
      await expect(items).toHaveCount(0);
      await expect(
        picker.getByRole("button", { name: "估价", exact: true }),
      ).toBeDisabled();
    },
  );
}
