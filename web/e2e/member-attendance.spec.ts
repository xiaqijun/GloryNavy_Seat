import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";

test.use({ timezoneId: "UTC" });
const now = "2026-12-14T06:20:00Z";
const pilot = { id: "112", name: "千钰" };
const corp = { id: "98530802", name: "荣耀海军" };
const note = "集结点在北境中转站。进队后请加入 Mumble，迟到成员在频道报到。";
const eventNames = ["边境巡航", "南线协同训练", "联合突击", "军团巡航", "新人协同训练", "东线护航", "周日晚巡", "后勤基础训练", "边境支援", "北境联训", "巡洋编队", "北境集结"];

async function openActivity(page: Page, manage = true) {
  const reads: string[] = [];
  const events = eventNames.map((title, i) => ({
    id: String(100 - i), title, corporation_id: corp.id, participants: i === 1 ? 0 : 6,
    starts_at: new Date(Date.parse("2026-12-14T06:00:00Z") + (i === 1 ? 2 : -i) * 86400000).toISOString(),
    version: "1", state: i < 2 ? "open" : "closed", can_manage: manage,
    pap_points: 1, pap_issued: i !== 1,
  }));
  const entries = ["北辰", "孤帆", "云野", "星野", "镜海", "白夜"].map((name, i) => ({
    name, character_id: String(120 + i), account_id: "account" + i,
    present: true, source: "fleet", recorded_at: now, pap_points: i < 4 ? 1 : 0,
    ship_type_id: ["620", "621", "621", "620", "620", "11987"][i],
    ship_name: ["狂怒者级", "奥内罗斯级", "奥内罗斯级", "狂怒者级", "狂怒者级", "扑猎者级"][i],
    solar_system_id: "30000112", solar_system_name: "M-OEE8",
  }));
  const fixtures: Record<string, unknown> = {
    modules: ["system", "identity", "access", "attendance", "eve", "wallet", "welfare", "structures"].map(
      id => ({ id, api_version: 1, version: "0.1.0" }),
    ),
    "identity/session": {
      authenticated: true, member_preview: true,
      session: { user_id: "user", character: pilot, csrf_token: "mock", expires_at: "2099-01-01T00:00:00Z" },
    },
    "identity/characters": { characters: [{ ...pilot, status: "active", is_main: true }] },
    "access/me": { administrator: manage, can_manage: manage, site_roles: [], characters: [] },
    "community/profile": {
      version: "1", complete: true, qq: { value: "10000", version: "1", confirmation: "confirmed" },
      kook: { value: pilot.name, version: "1", confirmation: "confirmed" },
    },
    "attendance/context": { corporations: manage ? [corp] : [], characters: [pilot] },
    "attendance/events": { events, next_cursor: "" },
    "attendance/events/100/fleet-notice": {
      notice: {
        solar_system: "M-OEE8", meeting_point: "", doctrine: "巡洋舰队", commander: pilot.name,
        details: note, revision: 2,
        links: { commander_id: "112", fire_anchor: "孤帆", fire_anchor_id: "121", logistics_anchor: "北辰", logistics_anchor_id: "120", fitting_dna: "" },
      },
      characters: [pilot],
    },
    "attendance/events/100/fleet-dispatch": { dispatch: null },
    "attendance/online": {
      since: "2026-12-07T16:00:00Z", until: now, estimated: true, seconds: 0, observed_characters: 0,
      days: Array.from({ length: 7 }, (_, i) => ({
        date: new Date(Date.parse(now) - (6 - i) * 86400000).toISOString().slice(0, 10),
        seconds: 0, samples: 0,
      })),
      members: [],
    },
    "attendance/pap": { points: 0, events: 0, participations: 0, rows: [], more: false },
    "attendance/pap/pending": { events: [], next_cursor: "" },
    "attendance/pap-requirement": { source: "alliance", monthly_points: 3, version: "1", can_manage: false },
    "attendance/alliance-pap": {
      source: "alliance", month: "2026-12", points: 3, available: true, complete: true,
      state: "ready", records_total: 1, last_synced_at: now, version: "1", can_manage: false,
      characters: [{ character_id: Number(pilot.id), character_name: pilot.name, pap: 3 }],
    },
    "attendance/alliance-pap/conversions": { months: [] },
  };
  for (const event of events) {
    const path = "attendance/events/" + event.id;
    fixtures[path] = { event, entries: event.participants ? entries : [] };
    fixtures[path + "/source"] = { source_character_id: pilot.id, revision: "1", invalid: false };
    fixtures[path + "/fleet-motd"] = { state: "none" };
    fixtures[path + "/fleet-notice"] ??= { notice: null, characters: [pilot] };
  }
  await page.clock.setFixedTime(new Date(now));
  await page.route("https://images.evetech.net/**", r => r.abort());
  await page.route("**/api/v1/**", r => {
    const path = new URL(r.request().url()).pathname.slice("/api/v1/".length);
    expect(r.request().method()).toBe("GET");
    reads.push(path);
    return r.fulfill({ json: { data: fixtures[path] ?? {} } });
  });
  await page.goto("/member.html?lang=zh-CN#/attendance?view=events&event=100");
  await expect(page.getByRole("heading", { name: "边境巡航" })).toBeVisible();
  return reads;
}

async function capture(page: Page, name: string) {
  const folder = process.env.SEAT_CAPTURE_DIR;
  if (folder) await page.screenshot({
    path: join(folder, name + ".png"), animations: "disabled", scale: "css",
  });
}

test("attendance displays the connected agenda, notice, PAP progress and ship composition", async ({ page, hasTouch }) => {
  const width = hasTouch ? 375 : 1920;
  await page.setViewportSize({ width, height: hasTouch ? 812 : 1080 });
  const reads = await openActivity(page);
  await expect(page.getByText(note, { exact: true })).toBeVisible();
  await expect(page.getByText("PAP 已发 4/6")).toBeVisible();
  await expect(page.getByRole("heading", { name: "舰船构成" })).toBeVisible();
  await expect(page.locator(".co-brief")).toContainText("14:00");
  await expect(page.getByRole("button", { name: "点名并发放 PAP" })).toBeEnabled();
  await expect(page.getByRole("tab")).toHaveCount(4);
  await capture(page, "attendance-" + width);
  await page.getByRole("button", { name: "舰队公告", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "舰队公告" });
  await expect(dialog.getByRole("button", { name: "保存公告" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "同步舰队置顶" })).toBeEnabled();
  await expect(dialog.locator(".fleet-notice-preview")).toContainText(note);
  await capture(page, "attendance-notice-" + width);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  for (const [w, h] of hasTouch ? [[320, 720], [375, 812]] : [[1536, 760], [1920, 1080], [2560, 1440], [3840, 2160]]) {
    await page.setViewportSize({ width: w, height: h });
    await expect.poll(() => page.evaluate(() => Math.max(
      document.documentElement.scrollWidth - innerWidth,
      ...Array.from(document.querySelectorAll(".co-details,.co-crew,.co-brief,.co-list-scroll"))
        .filter(el => el.clientWidth).map(el => el.scrollWidth - el.clientWidth),
    )), { message: "No horizontal overflow at " + w }).toBeLessThanOrEqual(1);
    if (w === 3840) await expect(page.locator(".co-mix-ring")).toBeVisible();
  }
  if (hasTouch) await page.getByRole("button", { name: "返回活动记录" }).click();
  await page.getByRole("button", { name: /南线协同训练/ }).click();
  await expect(page.locator(".attendance-detail-title")).toContainText("待集结");
  await expect(page.locator(".co-brief")).not.toContainText(note);
  await expect(page.getByText("尚未点名", { exact: true })).toBeVisible();
  expect(reads.filter(path => path.endsWith("/fleet-notice")).every(path => /events\/(100|99)\//.test(path))).toBeTruthy();
});

test("an attendee can inspect the roster without manager controls or notice queries", async ({ page, hasTouch }) => {
  const width = hasTouch ? 375 : 1920;
  await page.setViewportSize({ width, height: hasTouch ? 812 : 1080 });
  const reads = await openActivity(page, false);
  await expect(page.getByText("PAP 已发 4/6")).toBeVisible();
  await expect(page.getByRole("button", { name: /点名并发放|舰队公告|活动结束|结束活动|创建活动/ })).toHaveCount(0);
  expect(reads.filter(path => /\/(fleet-notice|fleet-motd|source)$/.test(path))).toEqual([]);
  await page.getByRole("tab", { name: "在线时长" }).click();
  await expect(page).toHaveURL(/view=online/);
  await expect(page.getByText("暂无已绑定角色", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "显示每日明细" }).click();
  await expect(page.getByRole("table", { name: "每日在线时长" })).toBeVisible();
  await capture(page, "attendance-online-" + width);
  await page.getByRole("tab", { name: "军团 PAP" }).click();
  await expect(page).toHaveURL(/view=pap/);
  await expect(page.getByText("暂无军团 PAP", { exact: true })).toBeVisible();
  await capture(page, "attendance-pap-" + width);
  await page.getByRole("tab", { name: "联盟 PAP" }).click();
  await expect(page).toHaveURL(/view=alliance-pap/);
  await expect(page.getByText("联盟 PAP 明细", { exact: true })).toBeVisible();
  await capture(page, "attendance-alliance-" + width);
});
