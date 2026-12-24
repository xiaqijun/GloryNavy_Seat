import { msg } from "./i18n";
import { guideTopic } from "./guide-topics";
import { publicPath, type PublicPage, type PublicLocale } from "./public-paths";

export const publicSiteURL = "https://seat.glorynavy.com/";
export const publicSiteLogo = `${publicSiteURL}images/glory-navy-logo.png`;
export const publicSiteImage = `${publicSiteURL}images/glory-navy-hologram.png`;

export function publicSiteMetadata(page: PublicPage = "home") {
  if (page === "recruitment")
    return {
      title: msg("EVE 欧服华人军团招募与新人入团指南｜荣耀海军 Glory Navy"),
      description: msg("想在 EVE 欧服加入华人军团？了解荣耀海军的 00 PVP 招募要求、Mumble 语音和新人首次出勤准备。加入 QQ 群 674743797 联系管理员，再在游戏内申请。"),
    };
  if (page === "fleet-activity")
    return {
      title: msg("EVE 宁静服舰队活动与公开战绩｜荣耀海军 Glory Navy"),
      description: msg("查看荣耀海军在 EVE 宁静服的 00 PVP 舰队、古斯塔斯 PVE 教学与工业采矿活动，了解军团历史和近六个月的公开击毁记录，并在 zKillboard 核对来源。"),
    };
  if (page !== "home") return guideTopic(page);
  const title = msg("荣耀海军 Glory Navy｜EVE Online 军团招募与成员服务");
  const description = msg(
    "荣耀海军（Glory Navy）是 EVE Online 宁静服的 00 PVP 军团。2016 年成立于晨曦服，2021 年在宁静服重建。了解军团舰队、PVE 教学、工业生产、成员福利及入团要求，加入 QQ 招募群 674743797。",
  );
  return { title, description };
}

// Only stable facts already visible on the public homepage belong here.
// Current member counts, PAP, wallet data and benefits amounts are not embedded.
function pageURL(page: PublicPage, language: PublicLocale) {
  return new URL(publicPath(page, language), publicSiteURL).href;
}

export function publicSiteStructuredData(language: PublicLocale, page: PublicPage) {
  const { title, description } = publicSiteMetadata(page);
  const url = pageURL(page, language);
  const organization = `${publicSiteURL}#organization`;
  const website = `${publicSiteURL}#website`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": organization,
        name: "Glory Navy",
        alternateName: ["荣耀海军", "GloryNavy", "GNV"],
        url: publicSiteURL,
        logo: publicSiteLogo,
        description: publicSiteMetadata().description,
        sameAs: ["https://zkillboard.com/corporation/98530802/"],
      },
      {
        "@type": "WebSite",
        "@id": website,
        url: publicSiteURL,
        name: "荣耀海军 Glory Navy",
        publisher: { "@id": organization },
        inLanguage: ["zh-CN", "en"],
      },
      {
        "@type": "WebPage",
        "@id": `${url}#webpage`,
        url,
        name: title,
        description,
        isPartOf: { "@id": website },
        about: { "@id": organization },
        inLanguage: language,
        ...(page === "home" ? {} : { breadcrumb: { "@id": url + "#breadcrumb" } }),
      },
      ...(page === "home" ? [] : [{
        "@type": "BreadcrumbList",
        "@id": url + "#breadcrumb",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: msg("首页"), item: pageURL("home", language) },
          {
            "@type": "ListItem", position: 2, item: url,
            name: page === "recruitment" ? msg("入团指南")
              : page === "fleet-activity" ? msg("舰队战绩") : guideTopic(page).label,
          },
        ],
      }]),
    ],
  };
}

export type PageHeadItem = {
  tag: "meta" | "link" | "script";
  attrs: Record<string, string>;
  text?: string;
};

export function pageHeadItems(
  page: PublicPage | undefined,
  language: PublicLocale,
): PageHeadItem[] {
  const items: PageHeadItem[] = [
    {
      tag: "meta",
      attrs: {
        name: "robots",
        content: page
          ? "index, follow, max-image-preview:large"
          : "noindex, nofollow",
      },
    },
  ];
  if (!page) return items;
  const { title, description } = publicSiteMetadata(page);
  const url = pageURL(page, language);
  for (const hreflang of ["zh-CN", "en", "x-default"] as const) {
    const href = pageURL(page, hreflang === "x-default" ? "zh-CN" : hreflang);
    items.push({ tag: "link", attrs: { rel: "alternate", hreflang, href } });
  }
  items.push(
    { tag: "meta", attrs: { name: "description", content: description } },
    { tag: "link", attrs: { rel: "canonical", href: url } },
    { tag: "meta", attrs: { property: "og:type", content: "website" } },
    {
      tag: "meta",
      attrs: { property: "og:site_name", content: "荣耀海军 Glory Navy" },
    },
    {
      tag: "meta",
      attrs: {
        property: "og:locale",
        content: language === "en" ? "en_US" : "zh_CN",
      },
    },
    { tag: "meta", attrs: { property: "og:url", content: url } },
    { tag: "meta", attrs: { property: "og:title", content: title } },
    {
      tag: "meta",
      attrs: { property: "og:description", content: description },
    },
    { tag: "meta", attrs: { property: "og:image", content: publicSiteImage } },
    { tag: "meta", attrs: { property: "og:image:type", content: "image/png" } },
    { tag: "meta", attrs: { property: "og:image:width", content: "1200" } },
    { tag: "meta", attrs: { property: "og:image:height", content: "630" } },
    {
      tag: "meta",
      attrs: {
        property: "og:image:alt",
        content: msg("荣耀海军军团徽标"),
      },
    },
    {
      tag: "meta",
      attrs: { name: "twitter:card", content: "summary_large_image" },
    },
    { tag: "meta", attrs: { name: "twitter:title", content: title } },
    {
      tag: "meta",
      attrs: { name: "twitter:description", content: description },
    },
    { tag: "meta", attrs: { name: "twitter:image", content: publicSiteImage } },
    {
      tag: "meta",
      attrs: {
        name: "twitter:image:alt",
        content: msg("荣耀海军军团徽标"),
      },
    },
    {
      tag: "script",
      attrs: { type: "application/ld+json" },
      text: JSON.stringify(publicSiteStructuredData(language, page)).replace(
        /</g,
        "\\u003c",
      ),
    },
  );
  return items;
}
