import { test, expect, type Page } from "@playwright/test";

async function waitForLanding(page: Page) {
  // The public document may be visible before hydration installs the controls.
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", "true");
  await page.waitForFunction(() =>
    document.documentElement.style.getPropertyValue("--landing-header-height") !== "");
}

async function expectChapterStart(page: Page, id: string) {
  await expect(page.locator(".public-home")).toHaveAttribute("data-chapter", id);
  await expect.poll(() => page.evaluate((chapter) => {
    const top = document.getElementById(chapter)!.getBoundingClientRect().top;
    return Math.abs(top - document.querySelector(".landing-topbar")!.getBoundingClientRect().bottom);
  }, id)).toBeLessThan(2);
  await expect(page.locator(".landing-nav [aria-current]")).toHaveAttribute("href", "#" + id);
}

test("the recruitment anchor survives a layout change and a language reload", async ({ page, browserName, isMobile }) => {
  await setup(page, "anonymous");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/?view=public#join");
  await expectChapterStart(page, "join");
  for (const [width, height] of [[390,844], [1600,900], [360,740]]) {
    await page.setViewportSize({ width, height });
    await expectChapterStart(page, "join");
    await expect(page.locator(".landing-group-number")).toBeInViewport();
  }
  await page.getByRole("button", {name: "切换为英文"}).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expectChapterStart(page, "join");
  await expect(page).toHaveURL("/en/?view=public#join");
  if (browserName === "webkit" && isMobile) {
    // Mobile WebKit does not implement mouse.wheel. Exercise the same reading offset.
    await page.waitForLoadState("load");
    await page.evaluate(() => new Promise<void>(done => {
      // Wait for the scroll event and its reading-position frame before resizing.
      window.addEventListener("scroll", () => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      }, { once: true });
      window.scrollBy({ top: 220, behavior: "instant" });
    }));
  } else {
    await page.mouse.wheel(0, 220);
  }
  await expect.poll(() => page.locator("#join").evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(-50);
  await page.setViewportSize({ width: 375, height: 770 });
  await expect(page.locator("#join")).toHaveAttribute("data-active", "true");
  await expect.poll(() => page.locator("#join").evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(-30);
});

test("selected activity survives reload, language change and history", async ({page}) => {
  await setup(page, "anonymous");
  await page.emulateMedia({reducedMotion: "reduce"});
  await page.goto("/?view=public#fleet");
  await expectChapterStart(page, "fleet");
  const choices = page.locator(".landing-choices button");
  await choices.nth(1).click();
  await expect(page).toHaveURL("/?view=public&activity=pve#fleet");
  await choices.nth(2).click();
  await expect(page).toHaveURL("/?view=public&activity=industry#fleet");
  await page.goBack();
  await expect(choices.nth(1)).toHaveAttribute("aria-pressed", "true");
  await page.goForward();
  await page.reload();
  await expect(choices.nth(2)).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "切换为英文" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expectChapterStart(page, "fleet");
  await expect(choices.nth(2)).toHaveAttribute("aria-pressed", "true");
  await choices.first().click();
  await expect(page).toHaveURL("/en/?view=public#fleet");
});

test("the record highlights the real peak only for a complete six-month window", async ({ page }) => {
  await setup(page, "anonymous");
  const now = new Date();
  const months = Array.from({length: 6}, (_, i) => ({
    month: new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-5+i,1)).toISOString().slice(0,7),
    kills: (i === 2 ? 1452 : 0) as number | null, value: null,
  }));
  await page.route("**/api/v1/eve/public/activity", route => route.fulfill({json:{data:{
    corporation_id: 98530802, online: null, combat: {months, updated_at: now.toISOString(), stale: false},
  }}}));
  await page.goto("/#strength");
  const record = page.locator(".landing-record");
  await expect(record).toContainText("1,452");
  await expect(record.locator("time")).toHaveAttribute("datetime", months[2].month);
  await expect(record).not.toContainText("ISK");
  await expect(page.locator(".landing-stat dd").nth(1)).toHaveText("0");
  months[0].kills = null;
  await page.reload();
  await expect(page.locator(".landing-stats")).toHaveAttribute("aria-busy","false");
  await expect(record).toHaveCount(0);
});

test("the scene fades behind stationary text and stops moving on request", async ({ page }) => {
  await setup(page, "anonymous");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/#fleet");
  await expectChapterStart(page, "fleet");
  const sky = page.locator('.landing-sector[data-sector="pve"]');
  const ship = page.locator('.landing-operation-art img[data-selected="true"]');
  await page.locator(".landing-choices button").nth(1).click();
  await expect(sky).toHaveCSS("opacity", "1");
  await expect(ship).toHaveCSS("animation-name", "landing-approach");
  await expect(page.locator("#fleet figcaption")).toHaveCSS("transform", "none");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(ship).toHaveCSS("animation-name", "none");
  await expect(sky).toHaveCSS("transition-duration", "0s");
  await page.locator(".landing-brand").click();
  await page.locator(".landing-hero-actions .landing-primary").click();
  await expectChapterStart(page, "join");
  await page.keyboard.press("Tab");
  await expect(page.locator(".landing-contact-buttons button")).toBeFocused();
});

test("language switching reloads anchored pages in both directions", async ({ page }) => {
  await setup(page, "anonymous");
  let documents = 0;
  page.on("request", request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents++; });
  await page.goto("/?view=public#strength");
  await waitForLanding(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await page.getByRole("button", {name:"切换为英文"}).click();
  await expect(page).toHaveURL("/en/?view=public#strength");
  await waitForLanding(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", {name:"About us"})).toBeVisible();
  await page.getByRole("button", {name:"Switch to Chinese"}).click();
  await expect(page).toHaveURL("/?view=public#strength");
  await waitForLanding(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  expect(documents).toBe(3);
});

async function setup(
  page: Page,
  mode: "anonymous" | "signed-in" | "failed" | "system-only",
) {
  let state = mode;
  let statusCalls = 0;
  let sessionCalls = 0;
  let moduleCalls = 0;
  await page.route("https://web.ccpgamescdn.com/**", (route) => route.abort());
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { data } });
    if (path === "/api/v1/eve/public/activity") {
      const now = new Date();
      const months = Array.from({ length: 6 }, (_, i) => ({ month: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + i, 1)).toISOString().slice(0, 7), kills: 100 + i, value: 12340000000 }));
      return json({ corporation_id: 98530802, combat: { months, updated_at: now.toISOString(), stale: false }, online: { characters: 8, covered_characters: 20, bound_characters: 25, updated_at: now.toISOString(), expires_at: new Date(now.getTime()+180000).toISOString() } });
    }
    if (path === "/api/v1/eve/public/corporation")
      return json({
        corporation_id: 98530802,
        name: "Glory Navy",
        ticker: "G.N.V",
        member_count: 379,
        date_founded: "2017-09-27T11:40:29Z",
        updated_at: "2026-09-23T00:00:00Z",
        stale: false,
        alliance: {
          id: 99003581,
          name: "Fraternity.",
          ticker: "FRT",
          corporation_count: 213,
        },
      });
    if (path === "/api/v1/modules") {
      moduleCalls++;
      return json(
        (mode === "system-only"
          ? ["system"]
          : ["system", "identity", "eve"]
        ).map((id) => ({ id, version: "0.1.0", api_version: 1 })),
      );
    }
    if (path === "/api/v1/identity/session") {
      sessionCalls++;
      if (state === "failed")
        return route.fulfill({
          status: 503,
          json: { error: { message: "Unavailable" } },
        });
      return json({
        authenticated: state === "signed-in",
        session:
          state === "signed-in"
            ? {
                user_id: "test-user",
                character: { id: "123", name: "测试角色" },
                csrf_token: "test-only",
                expires_at: "2099-01-01T00:00:00Z",
              }
            : null,
      });
    }
    if (path === "/api/v1/identity/characters") return json({ characters: [] });
    if (path === "/api/v1/eve/login-status") return json({ configured: true });
    if (path === "/api/v1/system/status") {
      statusCalls++;
      return json({
        name: "GloryNavy",
        version: "test",
        environment: "tranquility",
        database: "ready",
        schema_version: 1,
      });
    }
    return route.fulfill({
      status: 404,
      json: { error: { message: "Not found" } },
    });
  });
  return {
    recover: () => {
      state = "anonymous";
    },
    statusCalls: () => statusCalls,
    sessionCalls: () => sessionCalls,
    moduleCalls: () => moduleCalls,
  };
}

test("public home does not read private module or business data", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/v1/")) calls.push(path);
  });
  await setup(page, "anonymous");
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "荣耀海军", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "使用 EVE Online 登录" }),
  ).toBeVisible();
  await expect(page.locator(".sidebar, .topbar")).toHaveCount(0);
  expect(calls.length).toBeGreaterThan(0);
  expect(
    calls.every((path) =>
      ["/api/v1/identity/session", "/api/v1/eve/public/corporation", "/api/v1/eve/public/activity"].includes(
        path,
      ),
    ),
  ).toBe(true);
  await expect(page.locator(".landing-stats")).toContainText("379");
  await expect(page.locator(".landing-stat dt")).toHaveText(["军团角色", "本月击毁", "击毁价值"]);
  await expect(page.locator(".landing-stat dd")).toHaveText(["379", "105", "12.3B ISK"]);
  await expect(page.locator(".landing-combat-chart")).toHaveCount(0);
  await expect(page.locator(".landing-stat dd[title], .landing-stat p")).toHaveCount(0);
});

test("missing activity keeps dated public records and corporation data", async ({ page }) => {
  await setup(page, "anonymous");
  await page.route("**/api/v1/eve/public/activity", route => route.fulfill({json:{data:{corporation_id:98530802,combat:null,online:null}}}));
  await page.goto("/#strength");
  await expect(page.locator(".landing-stat dd").first()).toHaveText("379");
  await expect(page.locator(".landing-stat dd").nth(1)).toHaveText(/^[\d,]+$/);
  await expect(page.locator(".landing-stat dt").nth(1)).toContainText(/\d{4}-\d{2}/);
  await expect(page.locator(".landing-data-footer")).toContainText("最近可用快照");
  await expect(page.locator(".landing-combat-chart")).toHaveCount(0);
});

test("signed-in visitors keep introduction with a workspace link", async ({
  page,
}) => {
  await setup(page, "signed-in");
  await page.goto("/");
  await expect(page.getByRole("link", { name: "进入工作台" })).toHaveAttribute(
    "href",
    "/workspace",
  );
  await page.getByRole("link", { name: "进入工作台" }).click();
  await expect(
    page.getByRole("heading", { name: "工作台", exact: true }),
  ).toBeVisible();
});

test("session outage does not hide public content or recruitment", async ({
  page,
}) => {
  await setup(page, "failed");
  await page.goto("/");
  await page
    .locator(".landing-hero-copy")
    .getByRole("link", { name: "加入我们" })
    .click();
  await expect(
    page.getByRole("button", { name: "复制 QQ 群号" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "加入 KOOK" })).toHaveAttribute(
    "href",
    "https://kook.vip/h9CYhU",
  );
  await expect(
    page.getByRole("heading", { name: "工作台", exact: true }),
  ).toHaveCount(0);
});

test("anonymous workspace returns to the public home", async ({ page }) => {
  await setup(page, "anonymous");
  await page.goto("/workspace");
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("button", { name: "使用 EVE Online 登录" }),
  ).toBeVisible();
});

test("member navigation reuses fresh session and module catalog", async ({ page }) => {
  const requests = await setup(page, "signed-in");
  await page.goto("/workspace/");
  await expect(page.getByRole("heading", { name: "工作台", exact: true })).toBeVisible();
  const title = page.locator(".topbar h1");
  await expect(title).toHaveText("工作台");
  const initialSessionCalls = requests.sessionCalls();
  const initialModuleCalls = requests.moduleCalls();
  await page.locator('.desk-summary a[href="/account"]').click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole("heading", { name: "我的角色" })).toBeVisible();
  await expect(title).toHaveText("我的角色");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await page.goBack();
  await expect(title).toHaveText("工作台");
  expect(requests.sessionCalls()).toBe(initialSessionCalls);
  expect(requests.moduleCalls()).toBe(initialModuleCalls);
});

test("anonymous approval link does not preload its private page", async ({ page }) => {
  await setup(page, "anonymous");
  const approvalLoads: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/modules/approval/page.tsx"))
      approvalLoads.push(request.url());
  });
  await page.goto("/approvals");
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("button", { name: "使用 EVE Online 登录" }),
  ).toBeVisible();
  expect(approvalLoads).toHaveLength(0);
});

test("public login uses existing POST flow", async ({ page }) => {
  await setup(page, "anonymous");
  await page.route("**/api/v1/eve/login", async (route) => {
    expect(route.request().method()).toBe("POST");
    await route.fulfill({
      status: 303,
      headers: { Location: "/login?error=cancelled" },
    });
  });
  await page.goto("/");
  await waitForLanding(page);
  // Both the starting page and the sanitized destination are "/".
  // Observe the POST redirect first, before React handles the cancellation.
  await Promise.all([
    page.waitForURL(/\/login\?error=cancelled$/, { waitUntil: "commit" }),
    page.getByRole("button", { name: "使用 EVE Online 登录" }).click(),
  ]);
  await page.waitForURL("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("alert")).toHaveText("已取消登录，可以重新尝试。");
});

test("legacy login address redirects to the public home", async ({ page }) => {
  await setup(page, "anonymous");
  await page.goto("/login");
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("button", { name: "使用 EVE Online 登录" }),
  ).toBeVisible();
  await expect(page.locator(".sidebar, .topbar")).toHaveCount(0);
});

for (const width of [320, 375, 768, 1440]) {
  test(`public layout ${width}px supports both languages and reduced motion`, async ({
    page,
  }) => {
    await setup(page, "anonymous");
    await page.setViewportSize({ width, height: 960 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const locale of ["zh-CN", "en"]) {
      await page.goto(`/?lang=${locale}`);
      await expect(page.locator(".gnv-hologram[data-ready=true] canvas")).toBeVisible();
      await expect(page.getByRole("button", {
        name: locale === "en" ? "Play hologram" : "播放全息投影",
      })).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const box = await page.locator(".landing-login").boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      await expect(page.locator("#join-title")).toHaveCSS("opacity", "1");
      await expect(page.locator(".pin-spacer")).toHaveCount(0);
      for (const panel of await page.locator(".landing-activity").all()) {
        await expect(panel).toBeVisible();
      }
      await expect(
        page.getByRole("heading", { name: locale === "en" ? "Glory Navy" : "荣耀海军", exact: true }),
      ).toHaveCSS("opacity", "1");
      // Navigation remains reachable, with every target below the sticky header.
      for (const id of ["strength", "fleet", "support", "join"]) {
        await page.locator(`.landing-nav a[href="#${id}"]`).click();
    await expect(page.locator('.landing-nav a[aria-current="location"]')).toHaveAttribute("href", `#${id}`);
        const topbar = await page.locator(".landing-topbar").boundingBox();
        const target = await page.locator(`#${id}`).boundingBox();
        expect(target!.y).toBeGreaterThanOrEqual(topbar!.height - 1);
        // The final section can stop lower when the document has reached its end.
        if (target!.y > 240) {
          expect(await page.evaluate(() =>
            document.documentElement.scrollHeight - scrollY - innerHeight,
          )).toBeLessThanOrEqual(1);
        }
      }
      await expect(page.locator("main #join .landing-steps li")).toHaveCount(3);
    }
  });
}

test("the hologram adapts to orientation and keeps both actions in view", async ({ page }) => {
  await setup(page, "anonymous");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1600, height: 700 });
  await page.goto("/");
  const cover = page.locator("#home .gnv-hologram canvas");
  for (const [width, height] of [
    [1600, 700],
    [844, 390],
    [390, 844],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(cover).toBeVisible();
    await expect(page.getByRole("button", { name: "播放全息投影" })).toBeInViewport({ ratio: 1 });
    const emblem = await cover.boundingBox();
    const title = await page.locator("#landing-title").boundingBox();
    expect(emblem!.width).toBeGreaterThan(width * 0.35);
    if (width < height) expect(emblem!.y + emblem!.height).toBeLessThan(title!.y);
    for (const target of ["join", "strength"]) {
      await expect(page.locator(`#home a[href="#${target}"]`)).toBeInViewport({ ratio: 1 });
    }
  }
  await expect(page.locator("#home .landing-stat")).toHaveCount(3);
  await page.locator('#home a[href="#strength"]').click();
  await expect(page.locator("#strength")).toHaveAttribute("data-active", "true");
  await expect(page.locator("#strength .landing-history > div:not(.landing-record) dt")).toHaveText(["2016", "2021.08"]);
});

test("public hologram pauses, rotates with the keyboard and resumes", async ({ page }) => {
  await setup(page, "anonymous");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const emblem = page.getByRole("slider", { name: "旋转荣耀海军全息徽标" });
  await expect(emblem).toBeVisible();
  await expect(page.locator("#home .ship-carousel, #home .landing-titan")).toHaveCount(0);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /glory-navy-hologram.png$/);
  await page.getByRole("button", { name: "暂停全息投影" }).click();
  await emblem.press("Enter");
  await expect(emblem).toHaveAttribute("aria-valuenow", "0");
  await emblem.press("ArrowLeft");
  await expect(emblem).toHaveAttribute("aria-valuenow", "355");
  await emblem.press("ArrowRight");
  await expect(emblem).toHaveAttribute("aria-valuenow", "0");
  for (const angle of [90, 180, 270, 0]) {
    await emblem.press("PageUp");
    await expect(emblem).toHaveAttribute("aria-valuenow", String(angle));
  }
  await emblem.press("End");
  await expect(emblem).toHaveAttribute("aria-valuenow", "359");
  await page.getByRole("button", { name: "播放全息投影" }).click();
  await expect(page.getByRole("button", { name: "暂停全息投影" })).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.getByRole("button", { name: "播放全息投影" })).toBeVisible();
});

test("the hologram revolves continuously past the back and across zero", async ({ page }) => {
  await page.clock.install();
  await setup(page, "anonymous");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await waitForLanding(page);
  await expect(page.locator("#home")).toHaveAttribute("data-active", "true");
  const emblem = page.locator(".gnv-hologram[data-paused=false] canvas");
  const degrees = async () => Number(await emblem.getAttribute("aria-valuenow"));
  await expect(emblem).toBeVisible();
  await expect.poll(degrees).not.toBe(16);
  // Keep time spent on browser round-trips out of each simulated quarter turn.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 60_000));
  await page.clock.runFor(64);
  const start = await degrees();
  const distance = async () => (await degrees() - start + 360) % 360;
  await page.clock.fastForward(3000);
  const quarter = await distance();
  expect(quarter).toBeGreaterThan(45);
  expect(quarter).toBeLessThan(135);
  await page.clock.fastForward(3000);
  expect(Math.abs(await distance() - 180)).toBeLessThanOrEqual(3);
  await page.clock.fastForward(3000);
  expect(Math.abs(await distance() - quarter - 180)).toBeLessThanOrEqual(3);
  await page.clock.fastForward(3000);
  const full = await distance();
  expect(Math.min(full, 360 - full)).toBeLessThanOrEqual(3);
  // Start from a known face to check that it lingers before passing the rim.
  await page.getByRole("slider").press("Enter");
  await page.getByRole("button", { name: "播放全息投影" }).click();
  // IntersectionObserver starts the frame loop asynchronously after resuming.
  // Advance only until the first visible turn, then measure from that angle.
  await expect.poll(async () => {
    await page.clock.runFor(48);
    return degrees();
  }).toBeGreaterThan(0);
  expect(await degrees()).toBeLessThan(5);
  await page.clock.fastForward(1500);
  expect(await degrees()).toBeLessThan(36);
  expect(await degrees()).toBeGreaterThan(20);
});

test("dragging the hologram changes its depth view without changing chapters", async ({ page }) => {
  await setup(page, "anonymous");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const emblem = page.getByRole("slider");
  await expect(emblem).toBeVisible();
  const box = (await emblem.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.6, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, y, { steps: 4 });
  await page.mouse.up();
  expect(Number(await emblem.getAttribute("aria-valuenow"))).toBeCloseTo(268, -1);
  await expect(page.locator("#home")).toHaveAttribute("data-active", "true");
});

test("the static badge remains available without a rendering context", async ({ page }) => {
  await setup(page, "anonymous");
  await page.addInitScript(() => {
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { value: () => null });
  });
  await page.goto("/");
  await expect(page.getByRole("img", { name: "荣耀海军军团徽标" })).toBeVisible();
  await expect(page.locator(".gnv-hologram button")).toHaveCount(0);
});

test("fleet selections change the scene and preparation advice without leaving the chapter", async ({page}) => {
  await setup(page, "anonymous");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#fleet");
  for (const [title, tip, image] of [
    ["PVE 教学", "第一次进死亡空间", "home-machariel.png"],
    ["工业生产", "在哪儿交矿", "home-rorqual.png"],
    ["PVP 舰队", "集结星系", "home-nyx.png"],
  ]) {
    const choice = page.getByRole("button", {name: new RegExp(title)});
    await choice.click();
    await expect(choice).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#operation-preview figcaption")).toContainText(tip);
    const art = page.locator('#operation-preview img[data-selected="true"]');
    await expect(art).toHaveAttribute("src", "/images/" + image);
    await expect.poll(() => art.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
    await expect(page).toHaveURL(/#fleet$/);
  }
});

test("activities remain readable through navigation and leaving the page", async ({ page }) => {
  await setup(page, "signed-in");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator(".landing-activity")).toHaveCount(6);
  for (const id of ["fleet", "join", "fleet"]) {
    await page.locator(`.landing-nav a[href="#${id}"]`).click();
    await expect(page.locator('.landing-nav a[aria-current="location"]')).toHaveAttribute("href", `#${id}`);
    await expect(page.locator(`#${id}`)).toBeInViewport();
    if (id === "fleet") {
      for (const activity of await page.locator("#fleet .landing-activity").all()) {
        await expect(activity).toBeInViewport();
        await expect(activity).toHaveCSS("opacity", "1");
      }
    }
    await expect(page.locator(".pin-spacer")).toHaveCount(0);
  }
  // Finish the menu animation before starting an independent native scroll.
  await expect(page.locator(".public-home")).not.toHaveAttribute("data-chapter-scrolling", "true");
  await page.evaluate(() => document.querySelector("#support")!.scrollIntoView({ behavior: "instant", block: "start" }));
  await expect(page.locator('.landing-nav a[aria-current="location"]')).toHaveAttribute("href", "#support");
  await page.setViewportSize({ width: 1440, height: 1400 });
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await expect(page.locator('.landing-nav a[aria-current="location"]')).toHaveAttribute("href", "#join");
  await page.getByRole("link", { name: "进入工作台" }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(page.locator(".landing-activity, .pin-spacer")).toHaveCount(0);
  await page.goBack();
  await expect(page.locator(".landing-activity")).toHaveCount(6);
  await expect(page.locator(".pin-spacer")).toHaveCount(0);
});

test("unavailable public data never displays fabricated zero counts", async ({
  page,
}) => {
  await setup(page, "anonymous");
  await page.route("**/api/v1/eve/public/corporation", (route) =>
    route.fulfill({
      status: 503,
      json: {
        error: {
          code: "public_profile_unavailable",
          message: "公开军团资料暂不可用",
        },
      },
    }),
  );
  await page.goto("/");
  await expect(page.locator(".landing-data-footer")).toContainText(
    "公开资料暂不可用",
  );
  await expect(page.locator(".landing-stat dd").first()).toHaveText("—");
  await expect(page.getByRole("link", { name: "加入 KOOK" })).toHaveAttribute(
    "href",
    "https://kook.vip/h9CYhU",
  );
});


test('wheel and keyboard page forward and backward; route cleanup',async({page})=>{
 await setup(page,'signed-in'); await page.setViewportSize({width:1440,height:900});
 await page.emulateMedia({reducedMotion:'no-preference'}); await page.goto('/');
 await waitForLanding(page);
 await expect(page.locator('#home')).toHaveAttribute('data-active','true');
 await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
 await page.mouse.move(700,450); await page.mouse.wheel(0,450);
 await expect(page.locator('#strength')).toHaveAttribute('data-active','true');
 await expect.poll(()=>page.locator('#strength').evaluate(el=>Math.round(el.getBoundingClientRect().top))).toBe(80);
 await page.keyboard.press('PageDown');
 await expect(page.locator('#fleet')).toHaveAttribute('data-active','true');
 await expect.poll(()=>page.locator('#fleet').evaluate(el=>Math.round(el.getBoundingClientRect().top))).toBe(80);
 await page.mouse.wheel(0,-450);
 await expect(page.locator('#strength')).toHaveAttribute('data-active','true');
 await expect.poll(()=>page.locator('#strength').evaluate(el=>Math.round(el.getBoundingClientRect().top))).toBe(80);
 await page.locator('.landing-pager a[href="#fleet"]').click();
 await expect(page.locator('#fleet')).toHaveAttribute('data-active','true');
 await page.getByRole('link',{name:'进入工作台'}).click();
 await expect(page).toHaveURL(/workspace$/);
 await expect(page.locator('html')).toHaveCSS('scroll-snap-type','none');
 expect(await page.locator('html').evaluate(el=>el.style.getPropertyValue('--landing-header-height'))).toBe('');
 await page.goBack(); await expect(page.locator('#fleet')).toHaveAttribute('data-active','true');
});
test('legacy hash, short viewport, visible requirements and copy',async({page,context})=>{
 await setup(page,'anonymous'); await page.setViewportSize({width:320,height:568});
 await page.emulateMedia({reducedMotion:'reduce'}); await context.grantPermissions(['clipboard-read','clipboard-write']);
 await page.goto('/?view=public#about'); await expect(page).toHaveURL(/view=public#strength$/);
 await expect(page.locator('#strength')).toHaveAttribute('data-active','true');
 await page.locator('.landing-nav a[href="#join"]').click();
 await page.getByRole('button',{name:'复制 QQ 群号'}).click();
 expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe('674743797');
 await expect(page.locator('.landing-requirements li')).toHaveCount(5);
 await expect(page.locator('.landing-requirements summary')).toHaveCount(0);
 for (const requirement of await page.locator('.landing-requirements li').all()) await expect(requirement).toBeVisible();
 await expect(page.locator('.landing-pager')).toHaveCSS('position','static');
 await page.locator('.landing-requirements li').last().scrollIntoViewIfNeeded();
 await expect(page.locator('.landing-requirements li').last()).toBeInViewport();
 await page.locator('.landing-brand').click(); await expect(page.locator('#home')).toHaveAttribute('data-active','true');
 await page.goto('/?error=cancelled'); await expect(page.getByRole('alert')).toHaveText('已取消登录，可以重新尝试。');
});
test('touch swipes scroll naturally through chapters',async({browser})=>{
 const context=await browser.newContext({viewport:{width:375,height:812},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const page=await context.newPage(); await setup(page,'anonymous'); await page.goto('/');
 await expect(page.locator('#home')).toHaveAttribute('data-active','true');
 const cdp=await context.newCDPSession(page);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:180,y:700}]});
 for(let y=650;y>=220;y-=50) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:180,y}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(150);
 await expect.poll(() => page.evaluate(() => {
   const top = document.querySelector('.landing-topbar')!.getBoundingClientRect().height;
   const section = document.elementFromPoint(innerWidth / 2, top + (innerHeight - top) * 0.4)?.closest('.landing-page');
   return section?.getAttribute('data-active');
 })).toBe('true');
 await context.close();
});

test('cross-page scrolling stays readable and accepts a new destination', async ({ page }) => {
  await setup(page, 'anonymous');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await expect(page.locator('#home')).toHaveAttribute('data-active', 'true');
  const samples = await page.evaluate(async () => {
    const readings: { y: number; opacity: number; shifted: boolean; selected: string | null }[] = [];
    document.querySelector<HTMLAnchorElement>('.landing-nav a[href="#join"]')!.click();
    const started = performance.now();
    while (performance.now() - started < 1600) {
      await new Promise(requestAnimationFrame);
      const visible = document.elementFromPoint(innerWidth / 2, innerHeight / 2)!.closest('.landing-page')!;
      const content = visible.querySelector('.landing-page-content')!;
      const style = getComputedStyle(content);
      const selected = document.querySelector('.landing-nav [aria-current="location"]')?.getAttribute('href') ?? null;
      readings.push({ y: scrollY, opacity: Number(style.opacity), shifted: style.transform !== 'none', selected });
    }
    return readings;
  });
  expect(new Set(samples.map(({ y }) => y)).size).toBeGreaterThan(8);
  expect(samples.every(({ opacity, shifted }) => opacity === 1 && !shifted)).toBe(true);
  expect(samples.filter(({ y }) => y > 0).every(({ selected }) => selected === '#join')).toBe(true);
  await expect.poll(() => page.locator('#join').evaluate(el => Math.round(el.getBoundingClientRect().top))).toBe(80);
  await page.locator('.landing-brand').click();
  await page.locator('.landing-nav a[href="#fleet"]').click();
  await expect.poll(() => page.locator('#fleet').evaluate(el => Math.round(el.getBoundingClientRect().top))).toBe(80);
  await expect(page.locator('#fleet')).toHaveAttribute('data-active', 'true');
  await page.goBack();
  await expect(page).toHaveURL(/#home$/);
  await expect(page.locator('#home')).toHaveAttribute('data-active', 'true');
  await page.goForward();
  await expect(page).toHaveURL(/#fleet$/);
  await expect.poll(() => page.locator('#fleet').evaluate(el => Math.round(el.getBoundingClientRect().top))).toBe(80);
});

test('wheel input can interrupt an explicit chapter transition', async ({ page }) => {
  await setup(page, 'anonymous');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await expect(page.locator('#home')).toHaveAttribute('data-active', 'true');
  await page.mouse.move(700, 420);
  await page.evaluate(() => document.querySelector<HTMLAnchorElement>('.landing-nav a[href="#join"]')!.click());
  await page.waitForFunction(() => scrollY > 10);
  await page.mouse.wheel(0, -350);
  await expect(page.locator('#join')).toHaveAttribute('data-active', 'false');
  await expect.poll(() => page.locator('#join').evaluate(el => el.getBoundingClientRect().top >= innerHeight / 2)).toBe(true);
});

for (const viewport of [{ width: 375, height: 812 }, { width: 1100, height: 520 }]) {
  test(`reading between chapter starts at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await setup(page, 'anonymous');
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#join');
    await expect(page.locator('#join')).toHaveAttribute('data-active', 'true');
    await expect(page.locator('html')).toHaveCSS('scroll-snap-type', 'none');
    const positions = await page.evaluate(async () => {
      const section = document.querySelector('#join')!;
      const header = document.querySelector('.landing-topbar')!;
      const start = scrollY + section.getBoundingClientRect().top - header.getBoundingClientRect().height;
      window.scrollTo({ top: start + 120, behavior: 'instant' });
      await new Promise(requestAnimationFrame);
      return { actual: scrollY, intended: Math.min(start + 120, document.documentElement.scrollHeight - innerHeight) };
    });
    expect(Math.abs(positions.actual - positions.intended)).toBeLessThan(2);
    const offsetAfterClick = await page.evaluate(() => {
      document.querySelector<HTMLAnchorElement>('.landing-nav a[href="#fleet"]')!.click();
      return document.querySelector('#fleet')!.getBoundingClientRect().top -
        document.querySelector('.landing-topbar')!.getBoundingClientRect().bottom;
    });
    expect(Math.abs(offsetAfterClick)).toBeLessThan(2);
    await expect(page.locator('#fleet')).toHaveAttribute('data-active', 'true');
    await expect(page.locator('.landing-page-number')).toContainText('03');
    await expect(page.locator('.landing-pager a[href="#support"]')).toHaveCount(1);
  });
}

test("one retry restores both unavailable public statistics", async ({ page }) => {
  await setup(page, "anonymous");
  const failing = "**/api/v1/eve/public/*";
  await page.route(failing, route => route.fulfill({ status: 503, json: { error: { message: "Unavailable" } } }));
  await page.goto("/#strength");
  const footer = page.locator(".landing-data-footer");
  await expect(footer).toContainText("公开资料暂不可用");
  await expect(footer).toContainText("最近可用快照");
  const retry = footer.getByRole("button", { name: "重试" });
  await expect(retry).toHaveCount(1);
  await page.unroute(failing);
  await retry.click();
  await expect(page.locator(".landing-stat dd").first()).toHaveText("379");
  await expect(page.locator(".landing-stat dd").nth(1)).toHaveText("105");
  await expect(retry).toHaveCount(0);
});

test("narrow keyboard paging survives a late first image and pageshow", async ({ page }) => {
  await setup(page, "anonymous");
  await page.setViewportSize({ width: 412, height: 839 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  let releaseImage!: () => void;
  const pending = new Promise<void>(resolve => { releaseImage = resolve; });
  // In dev the React tree can mount after load. Start the same image during
  // parsing so both the dev shell and prerendered document have a pending load.
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const image = new Image();
      image.hidden = true;
      image.src = "/images/gnv-join.webp";
      document.body.append(image);
    }, { once: true });
  });
  await page.route("**/images/gnv-join.webp", async route => {
    await pending;
    await route.continue();
  });
  try {
    await page.goto("/?view=public#home", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() =>
      document.documentElement.style.getPropertyValue("--landing-header-height") !== "" && scrollY === 0);
    expect(await page.evaluate(() => document.readyState)).not.toBe("complete");
    const entries = await page.evaluate(() => history.length);
    // A pending initial fragment can be applied after the key handler, before scrollend.
    await page.evaluate(() => {
      window.addEventListener("keydown", () => {
        window.scrollTo({ top: 0, behavior: "instant" });
      }, { once: true });
    });
    await page.keyboard.press("PageDown");
    await expect(page).toHaveURL("/?view=public#strength");
    releaseImage();
    await page.waitForLoadState("load");
    await page.evaluate(() => new Promise<void>(done =>
      requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await expect(page.locator(".public-home")).toHaveAttribute("data-chapter", "strength");
    await expect(page).toHaveURL("/?view=public#strength");
    expect(await page.evaluate(() => history.length)).toBe(entries);
    const offset = await page.locator("#strength").evaluate(el =>
      el.getBoundingClientRect().top - document.querySelector(".landing-topbar")!.getBoundingClientRect().height);
    expect(Math.abs(offset)).toBeLessThan(1);
  } finally {
    releaseImage();
  }
});

test("narrow chapter paging moves one reading area and leaves the emblem in control", async ({ page }) => {
  await setup(page, "anonymous");
  await page.setViewportSize({ width: 412, height: 839 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?view=public#home");
  await expect(page.locator(".public-home")).toHaveAttribute("data-chapter", "home");
  // The prerendered chapter exists before the keyboard listeners are installed.
  await expect.poll(() => page.evaluate(() =>
    document.documentElement.style.getPropertyValue("--landing-header-height") !== "" && scrollY === 0,
  )).toBe(true);
  const height = await page.locator(".landing-topbar").evaluate(el => innerHeight - el.getBoundingClientRect().height);
  await page.keyboard.press("PageDown");
  await expect(page).toHaveURL("/?view=public#strength");
  expect(Math.abs(await page.evaluate(() => scrollY) - height)).toBeLessThan(1);
  await page.keyboard.press("PageUp");
  await expect(page).toHaveURL("/?view=public#home");
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  const emblem = page.getByRole("slider", { name: "旋转荣耀海军全息徽标" });
  await emblem.press("Home");
  await emblem.press("PageDown");
  await expect(emblem).toHaveAttribute("aria-valuenow", "270");
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test("scrolling updates the share link without adding history entries", async ({page}) => {
  await setup(page, "anonymous");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?view=public#home");
  await expect(page.locator("#home")).toHaveAttribute("data-active", "true");
  const entries = await page.evaluate(() => history.length);
  for (const [key, id] of [["PageDown", "strength"], ["End", "join"]]) {
    await page.keyboard.press(key);
    await expect(page.locator("#" + id)).toHaveAttribute("data-active", "true");
    await expect(page).toHaveURL("/?view=public#" + id);
    expect(await page.evaluate(() => history.length)).toBe(entries);
  }
  await page.locator(".landing-nav a[href='#fleet']").click();
  await expect(page).toHaveURL("/?view=public#fleet");
  await page.goBack();
  await expect(page.locator("#join")).toHaveAttribute("data-active", "true");
});

test("short phones show the selected activity's briefing without another swipe", async ({page}) => {
  await setup(page, "anonymous");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 360, height: 740 });
  for (const lang of ["zh-CN", "en"]) {
    await page.goto("/?lang=" + lang + "#fleet");
    await expect(page.locator("#fleet")).toHaveAttribute("data-active", "true");
    for (const button of await page.locator("#fleet .landing-activity").all()) {
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".landing-briefing")).toBeInViewport({ratio:1});
      await expect(page.locator("#fleet .landing-operation-summary:visible")).toHaveCount(1);
    }
  }
});
