// This allowlist is shared by the application, prerenderer and preview server.
// Never derive crawlable paths from the authenticated module registry.
export const publicPages = [
  "home", "recruitment", "fleet-activity", "chinese-corps", "frt-recruitment", "new-pilots",
] as const;
export type PublicPage = (typeof publicPages)[number];
export const publicLocales = ["zh-CN", "en"] as const;
export type PublicLocale = (typeof publicLocales)[number];

export function publicPath(page: PublicPage, locale: PublicLocale): string {
  const base = locale === "en" ? "/en/" : "/";
  return page === "home" ? base : base + page + "/";
}

export const publicRoutes = publicLocales.flatMap((locale) =>
  publicPages.map((page) => ({ page, locale, path: publicPath(page, locale) })),
);
export const publicPaths = publicRoutes.map(({ path }) => path);

export function publicRoute(pathname: string) {
  return publicRoutes.find(({ path }) => path === pathname);
}
