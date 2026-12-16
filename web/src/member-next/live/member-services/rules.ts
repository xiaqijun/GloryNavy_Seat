import type guide from "@/modules/system/help-content.json";
import type { Case } from "@/modules/loan/api";
import type { Name, Offer, Price } from "@/modules/lp/api";
import { estimate } from "@/modules/lp/api";
const fold = (s: string) => s.normalize("NFKC").toLowerCase();
function terms(value: string) {
  return fold(value).trim().split(/\s+/).filter(Boolean);
}
export function matchGuide(
  articles: typeof guide.articles,
  value: string,
  translate: (s: string) => string,
) {
  const words = terms(value);
  return articles.flatMap((article) => {
    const lines = [
      article.title,
      article.summary,
      ...article.sections.flatMap((s) => [s.title, ...s.steps, ...s.notes]),
      ...article.questions.flatMap((q) => [q.title, q.answer]),
    ].map((s) => translate(s));
    const all = fold(lines.join(" "));
    if (!words.every((w) => all.includes(w))) return [];
    let excerpt = lines[1];
    let best = 0;
    for (const line of lines.slice(2)) {
      const text = fold(line);
      const score = words.filter((word) => text.includes(word)).length;
      if (score > best) {
        excerpt = line;
        best = score;
      }
      if (best === words.length) break;
    }
    return [{ article, excerpt }];
  });
}

export function ownLoans(rows: Case[], user: string) {
  return rows
    .filter((r) => r.borrower_account_id === user)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}
export function loanView(path: string, view: string | null) {
  if (
    view === "risk" ||
    view === "evaluations" ||
    view === "business" ||
    view === "dashboard"
  )
    return view;
  return path === "/loans" ? "dashboard" : "business";
}
export function lpRows(
  offers: Offer[],
  names: Record<string, Name>,
  prices: Record<string, Price>,
  mode: "sell" | "buy",
  tax: number,
  query: string,
  sort: string,
  locale: string,
) {
  const words = terms(query);
  const name = (id: number) =>
    locale === "en"
      ? names[id]?.en || names[id]?.zh || ""
      : names[id]?.zh || names[id]?.en || "";
  const rank = (p: string | null) => (p === "LP" ? 0 : p === "AK" ? 1 : 2);
  const byGain = (a: number | null, b: number | null) =>
    a === null ? (b === null ? 0 : 1) : b === null ? -1 : b - a;
  return offers
    .filter((o) => {
      const hay = fold(
        [o.type_id, o.blueprint?.product.type_id]
          .flatMap((id) => (id ? [id, names[id]?.zh, names[id]?.en] : []))
          .join(" "),
      );
      return words.every((w) => hay.includes(w));
    })
    .map((offer) => ({ offer, ...estimate(offer, prices, mode, tax) }))
    .sort((a, b) => {
      if (sort === "name")
        return name(a.offer.type_id).localeCompare(
          name(b.offer.type_id),
          locale,
        );
      if (sort === "lp")
        return (
          a.offer.lp_cost - b.offer.lp_cost || a.offer.ak_cost - b.offer.ak_cost
        );
      if (sort === "profit") return byGain(a.profit, b.profit);
      return (
        Number(a.profit === null) - Number(b.profit === null) ||
        rank(a.point) - rank(b.point) ||
        byGain(a.efficiency, b.efficiency) ||
        byGain(a.profit, b.profit) ||
        a.offer.offer_id - b.offer.offer_id
      );
    });
}
