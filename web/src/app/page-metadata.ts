import { useEffect } from "react";
import { getLocale, msg } from "@/lib/i18n";
import { pageHeadItems, publicSiteMetadata } from "@/lib/public-site";
import type { PublicPage } from "@/lib/public-paths";

export function usePageMetadata(page: PublicPage | undefined) {
  useEffect(() => {
    // Build output and client navigation use the same managed tags.
    document.head
      .querySelectorAll("[data-site-meta]")
      .forEach((node) => node.remove());
    for (const item of pageHeadItems(page, getLocale())) {
      const node = document.createElement(item.tag);
      node.setAttribute("data-site-meta", "");
      for (const [key, value] of Object.entries(item.attrs))
        node.setAttribute(key, value);
      if (item.text) node.textContent = item.text;
      document.head.append(node);
    }
    if (!page) return;
    const title = publicSiteMetadata(page).title;
    document.title = title;
    return () => {
      if (document.title === title) document.title = msg("GloryNavy · 军团管理平台");
    };
  }, [page]);
}
