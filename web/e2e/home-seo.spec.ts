import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test as base, expect, type Page } from "@playwright/test";

// Vite dev serves the app shell, not the generated documents. Share a local
// preview per worker and use its origin for both page and request fixtures.
const test = base.extend<{}, { publicOrigin: string }>({
  publicOrigin: [async ({ browserName }, provide) => {
    const root = new URL("../", import.meta.url);
    if (!existsSync(new URL("dist/en/index.html", root))) {
      throw new Error(`${browserName} SEO 测试需要预渲染页面，请先在仓库根目录运行 npm --prefix web run build`);
    }
    const { preview } = await import("vite");
    const server = await preview({
      root: fileURLToPath(root),
      preview: { host: "127.0.0.1", port: 0, open: false },
    });
    try {
      const address = server.httpServer.address();
      if (!address || typeof address === "string") throw new Error("构建预览未监听 TCP 端口");
      await provide(`http://127.0.0.1:${address.port}`);
    } finally {
      await server.close();
    }
  }, { scope: "worker" }],
  baseURL: async ({ publicOrigin }, provide) => provide(publicOrigin),
});

async function publicAPI(page: Page, signedIn = false) {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/identity/session")
      return route.fulfill({
        json: {
          data: {
            authenticated: signedIn,
            session: signedIn
              ? {
                  user_id: "seo-test",
                  character: { id: "123", name: "test" },
                  csrf_token: "test-only",
                  expires_at: "2099-01-01T00:00:00Z",
                }
              : null,
          },
        },
      });
    if (path === "/api/v1/eve/public/corporation")
      return route.fulfill({
        json: {
          data: {
            corporation_id: 98530802,
            name: "Glory Navy",
            ticker: "G.N.V",
            member_count: 379,
            date_founded: "2017-09-27T00:00:00Z",
            updated_at: new Date().toISOString(),
            stale: false,
          },
        },
      });
    if (path === "/api/v1/eve/public/activity")
      return route.fulfill({
        json: {
          data: { corporation_id: 98530802, combat: null, online: null },
        },
      });
    if (path === "/api/v1/modules")
      return route.fulfill({
        json: { data: [{ id: "system", version: "test", api_version: 1 }] },
      });
    if (path === "/api/v1/eve/login-status")
      return route.fulfill({ json: { data: { configured: true } } });
    return route.fulfill({
      status: 401,
      json: { error: { message: "Unauthorized" } },
    });
  });
}

test("initial HTTP document contains public content, one canonical and linked entity data", async ({
  request,
}) => {
  const response = await request.get("/");
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain('data-prerendered="zh-CN"');
  expect(html).toContain("QQ 招募群");
  expect(html).toContain("674743797");
  expect(html).toContain("2016");
  expect(html).toContain("2021.08");
  expect(html).toContain("从晨曦到宁静");
  expect(html).toContain("80 多人的「小马队」");
  expect(html).toContain("我们欢迎五湖四海的新老朋友加入。");
  expect(html).toContain("古斯塔斯异常");
  expect(html).toContain("参加军团活动积累 PAP，结算成果壳币");
  expect(html).toContain("EVE Online 及官方舰船素材归 CCP 所有");
  expect(html).toContain("福利条件与额度以站内当前规则为准。");
  expect(html).not.toContain('id="boot-fallback"');
  expect(html).not.toContain("noindex");
  expect(html.match(/<h1\b/g)).toHaveLength(1);
  expect(html.match(/rel="canonical"/g)).toHaveLength(1);
  expect(html).toContain('href="https://seat.glorynavy.com/"');
  const json = html.match(
    /<script[^>]+type="application\/ld\+json"[^>]*>(.*?)<\/script>/s,
  )![1];
  const graph = JSON.parse(json)["@graph"];
  expect(graph.map((entry: { "@type": string }) => entry["@type"])).toEqual([
    "Organization",
    "WebSite",
    "WebPage",
  ]);
  expect(graph[0].sameAs).toEqual([
    "https://zkillboard.com/corporation/98530802/",
  ]);
  expect(graph[2].about["@id"]).toBe(graph[0]["@id"]);
  expect(graph[0]).not.toHaveProperty("member");
  expect(graph[0]).not.toHaveProperty("foundingDate");
});

const origin = "https://seat.glorynavy.com";
const topics = ["", "recruitment/", "fleet-activity/", "chinese-corps/", "frt-recruitment/", "new-pilots/"];
const paths = topics.flatMap((topic) => ["/" + topic, "/en/" + topic]);

test("crawl documents only advertise the twelve public pages", async ({
  request,
}) => {
  const robots = await request.get("/robots.txt");
  expect(robots.headers()["content-type"]).toContain("text/plain");
  const rules = await robots.text();
  expect(rules).toContain("Disallow: /");
  expect(rules).toContain(`Sitemap: ${origin}/sitemap.xml`);
  for (const path of paths) expect(rules).toContain(`Allow: ${path}$`);
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.headers()["content-type"]).toContain("xml");
  const xml = await sitemap.text();
  const urls = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1]);
  expect(urls.sort()).toEqual(paths.map((path) => origin + path).sort());
  expect(xml).not.toMatch(/workspace|account|lastmod/);
  const summary = await request.get("/llms.txt");
  expect(summary.headers()["content-type"]).toContain("text/plain");
  const content = await summary.text();
  expect(content).toContain("福利条件与额度以站内当前规则为准");
  expect(content).not.toMatch(/<html|\/account|\/workspace/);
  for (const path of paths) expect(content).toContain(origin + path);
});

test.describe("public HTML without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("legacy English links preserve the chapter and leave OAuth results alone", async ({ page, request }) => {
    await page.goto("/?lang=en#join");
    await expect(page).toHaveURL("/en/#join");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    const auth = await request.get("/?lang=en&error=invalid_state", { maxRedirects: 0 });
    expect(auth.status()).toBe(200);
  });

  for (const path of paths) {
    test(`${path} has a body, language links and matching structured data`, async ({
      page,
    }) => {
      const lang = path.startsWith("/en/") ? "en" : "zh-CN";
      const zh = path.replace(/^\/en\//, "/");
      const url = origin + path;
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      expect(response?.headers()["x-robots-tag"] ?? "").not.toContain(
        "noindex",
      );
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.locator("#root")).toHaveAttribute(
        "data-prerendered",
        lang,
      );
      await expect(page.locator("h1")).toBeVisible();
      await expect(page.locator("main")).toContainText(
        lang === "en" ? /Glory Navy/ : /荣耀海军/,
      );
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        "content",
        /^index,/,
      );
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        "href",
        url,
      );
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
        "content",
        url,
      );
      const links = page.locator('head link[rel="alternate"][hreflang]');
      await expect(links).toHaveCount(3);
      for (const code of ["zh-CN", "en", "x-default"]) {
        await expect(page.locator(`link[hreflang="${code}"]`)).toHaveAttribute(
          "href",
          origin + (code === "en" ? "/en" : "") + zh,
        );
      }
      const data = await page
        .locator('script[type="application/ld+json"]')
        .textContent();
      const graph = JSON.parse(data!)["@graph"];
      expect(graph).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ "@type": "Organization" }),
          expect.objectContaining({ "@type": "WebSite" }),
          expect.objectContaining({
            "@type": "WebPage",
            url,
            inLanguage: lang,
          }),
        ]),
      );
      if (zh !== "/") {
        expect(graph).toContainEqual(
          expect.objectContaining({ "@type": "BreadcrumbList" }),
        );
        const expected = {
          "/recruitment/": /674743797/,
          "/fleet-activity/": /zKillboard/i,
          "/chinese-corps/": /ISK/,
          "/frt-recruitment/": /674743797/,
          "/new-pilots/": /Mumble|FC/,
        }[zh];
        await expect(page.locator("main")).toContainText(expected!);
        await expect(page.locator(".pg-topics a")).toHaveCount(3);
        if (zh === "/fleet-activity/") {
          await expect(page.locator(".pg-body > section:first-child")).toHaveAttribute("id", "record");
          await expect(page.locator("#record tbody tr")).toHaveCount(6);
          await expect(page.locator("#record .pg-date")).toContainText("UTC");
          await expect(page.locator("#record .pg-total")).toContainText(/\d/);
        }
      } else {
        await expect(page.locator(".landing-stat dd").nth(1)).toHaveText(/^[\d,]+$/);
        await expect(page.locator(".landing-stat dt").nth(1)).toContainText(/\d{4}-\d{2}/);
        await expect(page.locator("#stats-title time")).toContainText("UTC");
        await expect(page.locator(".landing-data-footer")).toHaveCSS("margin-top", "0px");
      }
    });
  }
});

test("public introduction remains usable with JavaScript disabled", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 375, height: 812 },
  });
  const page = await context.newPage();
  await page.goto(`${baseURL}/#join`);
  await expect(
    page.getByRole("heading", { name: "加入荣耀海军", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".landing-group-number")).toContainText(
    "674743797",
  );
  await expect(page.locator(".landing-requirements li")).toHaveCount(5);
  await expect(
    page.locator('form[action="/api/v1/eve/login"]'),
  ).toHaveAttribute("method", "post");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.goto(`${baseURL}/en/?activity=pve#fleet`);
  await expect(page.locator(".landing-operation-summary:visible")).toHaveCount(3);
  await expect(page.locator(".landing-operation-summary strong:visible")).toHaveCount(3);
  await expect(page.locator(".landing-choices")).toBeHidden();
  await expect(page.locator(".landing-briefing")).toBeHidden();
  await expect(page.locator(".landing-contact-buttons button")).toBeHidden();
  await expect(page.locator(".landing-account a:visible")).toHaveAttribute("href", "/");
  await context.close();
});

for (const scripts of [true, false]) {
  test.describe(`guide language switch with scripting ${scripts}`, () => {
    test.use({ javaScriptEnabled: scripts });
    test("keeps a direct combat record link without moving ordinary visits", async ({ page }) => {
      await publicAPI(page);
      const language = page.locator(".pg-preferences a:visible");
      await page.goto("/fleet-activity/");
      await expect(language).toHaveAttribute("href", "/en/fleet-activity/");
      await page.goto("/fleet-activity/#record");
      await expect(language).toHaveAttribute("href", "/en/fleet-activity/#record");
      await language.click();
      await expect(page).toHaveURL(/\/en\/fleet-activity\/#record$/);
      await expect(page.locator("#record-title")).toBeInViewport();
      await expect(language).toHaveAttribute("href", "/fleet-activity/#record");
      expect((await language.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    });
  });
}

test("hydration keeps the document and metadata coherent, including English", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await publicAPI(page);
  await page.goto("/#strength");
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", "true");
  await expect(page.locator(".landing-stat dd").first()).toHaveText("379");
  await expect(page).toHaveTitle(/荣耀海军.*EVE Online/);
  await expect(page.locator('head meta[name="robots"]')).toHaveCount(1);
  await expect(page.locator('head link[rel="canonical"]')).toHaveCount(1);
  await expect(
    page.locator('head script[type="application/ld+json"]'),
  ).toHaveCount(1);
  expect(errors).toEqual([]);
  await page.goto("/?lang=en#join");
  await expect(page).toHaveTitle(
    "Glory Navy | EVE Online corporation recruitment & member services",
  );
  await expect(page.locator("#strength .landing-history")).toContainText(
    "over 80 pilots",
  );
  await expect(page.locator("#fleet")).toContainText(
    "Guristas anomalies and deadspace sites",
  );
  await expect(page.locator("#support")).toContainText(
    "convert it to Nutshell Coins",
  );
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute(
    "content",
    "en_US",
  );
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    /Tranquility/,
  );
  await expect(
    page.getByRole("heading", { name: "Join Glory Navy", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("switching public language preserves section and updates the canonical", async ({
  page,
}) => {
  await publicAPI(page);
  await page.goto("/#join");
  for (const path of ["/en/", "/"]) {
    await expect(page.locator("html")).toHaveAttribute(
      "data-app-ready",
      "true",
    );
    await page.locator(".language-switch").click();
    await expect(page).toHaveURL(path + "#join");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      origin + path,
    );
    await expect(page.locator("#join-title")).toBeInViewport();
  }
});

test("dated public records survive a failed fetch and yield to live data on retry", async ({page}) => {
  await publicAPI(page);
  let ready = false;
  const now = new Date();
  const months = Array.from({length: 6}, (_, i) => ({
    month: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + i, 1)).toISOString().slice(0, 7),
    kills: i === 2 ? null : 0, value: null,
  }));
  await page.route("**/api/v1/eve/public/activity", route => ready
    ? route.fulfill({json:{data:{corporation_id:98530802,online:null,
        combat:{months, updated_at:now.toISOString(),stale:false}}}})
    : route.fulfill({status:503,json:{error:{message:"offline"}}}));
  await page.goto("/fleet-activity/");
  await expect(page.locator("#record .pg-warning")).toContainText("最近可用快照");
  await expect(page.locator("#record tbody tr")).toHaveCount(6);
  ready = true;
  await page.locator("#record button").click();
  await expect(page.locator("#record .pg-warning")).toHaveCount(0);
  await expect(page.locator("#record tbody tr").first().locator("td")).toHaveText(["0", "—"]);
  await expect(page.locator("#record .pg-total")).toHaveCount(0);

  months[2].kills = 0;
  months[0].month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 6, 1))
    .toISOString().slice(0, 7);
  await page.reload();
  await expect(page.locator("#record tbody tr").last().locator("time")).toHaveText(months[0].month);
  await expect(page.locator("#record .pg-total")).toHaveCount(0);
});

test("public guides hydrate in both languages without private requests", async ({
  page,
}) => {
  const issues: string[] = [];
  page.on("pageerror", (error) => issues.push(error.message));
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (
      pathname.startsWith("/api/") &&
      !pathname.startsWith("/api/v1/eve/public/")
    )
      issues.push(pathname);
  });
  await publicAPI(page);
  for (const path of paths.filter((p) => p !== "/" && p !== "/en/")) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute(
      "data-app-ready",
      "true",
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      origin + path,
    );
    await expect(
      page.locator('script[type="application/ld+json"]'),
    ).toHaveCount(1);
    await expect(page.locator("main h1")).toBeVisible();
  }
  expect(issues).toEqual([]);
});

test("member documents and client navigation do not inherit public indexing", async ({
  page,
  request,
}) => {
  for (const path of ["/workspace", "/account", "/login", "/en/workspace/"]) {
    const response = await request.get(path, {
      headers: { Accept: "text/html" },
    });
    const html = await response.text();
    expect(html).toContain('content="noindex, nofollow"');
    expect(html).not.toMatch(
      /application\/ld\+json|data-prerendered|rel="canonical"|hreflang=/,
    );
  }
  await publicAPI(page, true);
  await page.goto("/");
  await page.getByRole("link", { name: "进入工作台" }).click();
  await expect(page).not.toHaveURL(/\/$/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, nofollow",
  );
  await expect(
    page.locator(
      'link[rel="canonical"], meta[property^="og:"], script[type="application/ld+json"]',
    ),
  ).toHaveCount(0);
});

test("OAuth errors still render without a hydration mismatch", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await publicAPI(page);
  await page.goto("/?error=invalid_state");
  await expect(page.locator(".landing-login-error")).toContainText(
    "登录请求已过期",
  );
  expect(errors).toEqual([]);
});
