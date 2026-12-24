import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { publicLocales, publicRoutes } from "../src/lib/public-paths.ts";
import { releaseCombatSnapshot } from "./public-combat-snapshot.mjs";

// Keep the official release directory independent of the opt-in member build.
// The Go browser test supplies a fresh temporary directory for each run.
const member = process.argv[2] === "--member";
const outDir = member ? (process.argv[3] ?? ".local/member-candidate") : "dist";
if (member) {
  await build({
    logLevel: "error",
    // Shared by the public home and deep links, only when member.html is built.
    define: { "import.meta.env.SEAT_DUAL_ENTRY": "true" },
    build: {
      outDir,
      emptyOutDir: !process.argv[3],
      rollupOptions: { input: ["index.html", "member.html"] },
    },
  });
}
const output = (file) => join(outDir, file);

const escape = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

// Resolve module-level labels separately per language, like two browser documents.
const original = await readFile(output("index.html"), "utf8");
if (
  !original.includes('<div id="root"></div>') ||
  !original.includes("<!--public-head-->") ||
  !original.includes('<html lang="zh-CN">')
)
  throw new Error("Public HTML template markers are missing");
const shell = member ? original.replace("<html ", "<html data-member-preview ") : original;
await writeFile(output("app.html"), shell);

const entries = [];
const combatSnapshot = await releaseCombatSnapshot(process.env.SEAT_REFRESH_PUBLIC_COMBAT === "1");
const combatJSON = JSON.stringify(combatSnapshot);
console.log("Public combat snapshot (UTC):", combatSnapshot.updated_at);
for (const language of publicLocales) {
  // Build the server entry with production transforms. Keeping it outside the
  // publish tree prevents server-only modules from becoming downloadable.
  const serverDir = join(process.cwd(), "node_modules/.cache/gnv-public", language);
  await build({
    logLevel: "error",
    publicDir: false,
    define: {
      "import.meta.env.SEAT_PRERENDER_LOCALE": JSON.stringify(language),
      "import.meta.env.SEAT_PRERENDER_COMBAT": JSON.stringify(combatJSON),
    },
    build: {
      ssr: "tooling/prerender-home.tsx",
      outDir: serverDir,
      emptyOutDir: false,
      rollupOptions: { output: { entryFileNames: "render.mjs" } },
    },
  });
  const { renderHome, pageHeadItems, publicSiteMetadata, publicSiteURL } =
    await import(pathToFileURL(join(serverDir, "render.mjs")).href);
  for (const { page, path, locale } of publicRoutes) {
    if (locale !== language) continue;
    const fetch = globalThis.fetch;
    let rendered;
    try {
      globalThis.fetch = () => {
        throw new Error("Prerendering must not fetch live data");
      };
      rendered = renderHome(path);
    } finally {
      globalThis.fetch = fetch;
    }
    const preloads = rendered.match(/<link\b[^>]*rel="preload"[^>]*\/>/g) ?? [];
    for (const preload of preloads) rendered = rendered.replace(preload, "");
    const head = pageHeadItems(page, locale)
      .map(({ tag, attrs, text }) => {
        const attributes = Object.entries(attrs)
          .map(([key, value]) => `${key}="${escape(value)}"`)
          .join(" ");
        return tag === "script"
          ? `<script data-site-meta ${attributes}>${text}</script>`
          : `<${tag} data-site-meta ${attributes}>`;
      })
      .join("\n");
    const { title, description } = publicSiteMetadata(page);
    const combatAttr = page === "home" || page === "fleet-activity"
      ? ` data-public-combat="${escape(combatJSON)}"`
      : "";
    const html = original
      .replace('<html lang="zh-CN">', `<html lang="${locale}">`)
      .replace(/<title>.*?<\/title>/s, () => `<title>${escape(title)}</title>`)
      .replace(/<meta data-site-meta name="robots"[^>]*>/, "")
      .replace("<!--public-head-->", () => `${head}\n${preloads.join("\n")}`)
      .replace(/<!--boot-fallback-start-->[\s\S]*?<!--boot-fallback-end-->/, "")
      .replace('<div id="root"></div>', () =>
        `<div id="root" data-prerendered="${locale}"${combatAttr}>${rendered}</div>`);
    if ((rendered.match(/<h1\b/g) ?? []).length !== 1 ||
        (page === "home" && (!rendered.includes("674743797") || !rendered.includes('id="requirements-title"'))) ||
        (page === "fleet-activity" && (!rendered.includes(combatSnapshot.updated_at) ||
          combatSnapshot.months.some(({ month }) => !rendered.includes(`="${month}"`)))) ||
        !html.includes(`rel="canonical" href="${new URL(path, publicSiteURL).href}"`))
      throw new Error("Incomplete public snapshot: " + path);
    const directory = output(path.slice(1));
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, "index.html"), html);
    entries.push({ path, locale, title, description, url: new URL(path, publicSiteURL).href });
  }

}

const base = entries[0].url;
await writeFile(output("robots.txt"), [
  "User-agent: *",
  "Disallow: /",
  ...entries.flatMap(({ path }) => [`Allow: ${path}$`, `Allow: ${path}?`]),
  "Allow: /assets/",
  "Allow: /images/",
  "Allow: /theme-init.js$",
  "Allow: /robots.txt$",
  "Allow: /sitemap.xml$",
  "Allow: /llms.txt$",
  "",
  `Sitemap: ${base}sitemap.xml`,
  "",
].join("\n"));
await writeFile(output("sitemap.xml"), [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...entries.map(({ url }) => `  <url><loc>${escape(url)}</loc></url>`),
  "</urlset>",
  "",
].join("\n"));
await writeFile(output("llms.txt"), [
  "# 荣耀海军 Glory Navy",
  "",
  "> EVE Online · Tranquility · G.N.V · Corporation 98530802",
  "",
  "## 中文",
  ...entries.filter(e => e.locale === "zh-CN").map(e => `- [${e.title}](${e.url})。${e.description}`),
  `- [成员保障](${base}#support)。福利条件与额度以站内当前规则为准。`,
  "",
  "## English",
  ...entries.filter(e => e.locale === "en").map(e => `- [${e.title}](${e.url}). ${e.description}`),
  `- [Member benefits](${base}en/#support). Eligibility and limits follow current SeAT rules.`,
  "",
  "## Sources",
  "- [Glory Navy on zKillboard](https://zkillboard.com/corporation/98530802/)",
  "",
  "这是 EVE Online 玩家军团网站。成员页面需要登录。EVE Online 及官方舰船素材归 CCP 所有。",
  "",
].join("\n"));
console.log(`Public home prerendered in ${publicLocales.length} languages, ${entries.length} public pages and crawl documents generated.`);
