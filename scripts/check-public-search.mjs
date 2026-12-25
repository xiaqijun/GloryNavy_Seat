// Read-only public verification. Never submit a URL, send credentials or follow redirects.
import assert from "node:assert/strict";

const site = "https://seat.glorynavy.com";
const origin = process.argv[2] ?? site;
if (origin !== site && !/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(origin))
  throw new Error("Use the official site or a loopback preview.");
const pages = ["/", "/recruitment/", "/fleet-activity/", "/chinese-corps/", "/frt-recruitment/", "/new-pilots/"];
const locales = ["zh-CN", "en"];
const localized = (path, language) => language === "en" ? "/en" + path : path;
const paths = pages.flatMap(path => locales.map(lang => localized(path, lang)));

async function read(path) {
  const response = await fetch(origin + path, {
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
    headers: { Accept: "text/html,application/xml,text/plain" },
  });
  assert.equal(response.status, 200, path);
  return { html: await response.text(), headers: response.headers };
}

const { html: xml } = await read("/sitemap.xml");
assert.deepEqual([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]).sort(),
  paths.map(path => site + path).sort(), "Sitemap public URL set");
const { html: robots } = await read("/robots.txt");
assert(robots.includes("Disallow: /") && robots.includes("Sitemap: " + site + "/sitemap.xml"));
const { html: summary } = await read("/llms.txt");
const titles = new Set();
for (const path of pages) {
  for (const lang of locales) {
    const uri = localized(path, lang);
    const { html, headers } = await read(uri);
    assert(headers.get("content-type")?.startsWith("text/html"));
    assert(!/noindex/i.test((headers.get("x-robots-tag") ?? "") + html.slice(0, html.indexOf("</head>"))), uri);
    assert(html.includes('<html lang="' + lang + '"') && html.includes('data-prerendered="' + lang + '"'), uri);
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1, uri);
    const images = html.match(/<img\b[^>]*>/gi) ?? [];
    assert(images.length > 0, uri + " missing public images");
    for (const image of images) {
      const src = image.match(/\ssrc="([^"]+)"/)?.[1];
      const alt = image.match(/\salt="([^"]*)"/)?.[1]?.trim();
      assert(alt, uri + " missing image description: " + src);
      assert.equal(/\p{Script=Han}/u.test(alt), lang === "zh-CN", uri + " image language: " + src);
    }
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    assert(title && !titles.has(title), uri + " missing or duplicate title");
    titles.add(title);
    const links = [...html.matchAll(/<link\b[^>]*>/gi)].map(m => m[0]);
    const hasLink = (attr, url) => links.filter(link => link.includes(attr) && link.includes('href="' + url + '"')).length === 1;
    assert(hasLink('rel="canonical"', site + uri), uri);
    for (const alternate of [...locales, "x-default"])
      assert(hasLink('hreflang="' + alternate + '"', site + localized(path, alternate)), uri + " " + alternate);
    const json = html.match(/<script[^>]+type="application\/ld\+json"[^>]*>(.*?)<\/script>/s);
    const graph = JSON.parse(json[1])["@graph"];
    assert(graph.some(node => node["@type"] === "WebPage" && node.url === site + uri && node.inLanguage === lang), uri);
    assert(robots.includes("Allow: " + uri + "$") && summary.includes(site + uri), uri);
    if (path === "/" || path === "/fleet-activity/") {
      const snapshot = html.match(/data-public-combat="([^"]+)"/)?.[1];
      assert(snapshot, uri + " missing public combat projection");
      const combat = JSON.parse(snapshot.replaceAll("&quot;", '"'));
      assert.deepEqual(Object.keys(combat).sort(), ["corporation_id", "months", "updated_at"]);
      assert.equal(combat.corporation_id, 98530802);
      assert.equal(combat.months.length, 6);
      for (const row of combat.months)
        assert.deepEqual(Object.keys(row).sort(), ["kills", "month", "value"]);
      if (path === "/fleet-activity/") {
        const rows = html.match(/<tbody>(.*?)<\/tbody>/s)?.[1] ?? "";
        assert.equal(rows.match(/<tr>/g)?.length, 6, uri);
        for (const row of combat.months) {
          assert(rows.includes(row.month) && rows.includes(">" + row.kills.toLocaleString(lang) + "</td>"), uri);
        }
        assert(html.includes(combat.updated_at) && html.includes("zKillboard"), uri);
      }
    } else {
      assert(!html.includes("data-public-combat="), uri);
    }
    console.log("OK", uri);
  }
}
for (const path of ["/login", "/workspace", "/account", "/member.html"]) {
  const { html, headers } = await read(path);
  assert(/noindex/i.test((headers.get("x-robots-tag") ?? "") + html.split("</head>")[0]), path);
  assert(!html.includes("application/ld+json") && !html.includes("data-prerendered="), path);
}
console.log("PASS: bilingual pages, crawl documents and private route separation.");
