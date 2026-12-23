import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getLocale } from "@/lib/i18n";
import { BenefitSkills } from "./benefit-evidence";

const key = (ids: string[]) => ["fittings", "names", getLocale(), ids];
const skill = (skill_id: string, name: string) => ({ skill_id, name, trained: 2, required: 4 });
function render(client: QueryClient, checks: ReturnType<typeof skill>[]) {
  const evidence = { checks, state: "missing", met: 0, total: checks.length, observed_at: null };
  return renderToStaticMarkup(
    <QueryClientProvider client={client}><BenefitSkills evidence={evidence} /></QueryClientProvider>,
  );
}

describe("growth review skill names", () => {
  it("fills only placeholders, deduplicates IDs and retains the original levels", () => {
    const client = new QueryClient();
    client.setQueryData(key(["3300", "3301"]), [
      { id: "3300", name: "射击学" }, { id: "3301", name: "小型混合炮台研究" },
    ]);
    const html = render(client, [
      ...["", "  ", "#3300", "3300", "技能 #3300", "Skill #3300"].map(name => skill("3300", name)),
      skill("3301", "#"), skill("3300", "历史技能名称"), skill("9000", "已命名"),
    ]);
    expect(html.match(/射击学/g)).toHaveLength(6);
    expect(html).toContain("小型混合炮台研究");
    expect(html).toContain("历史技能名称");
    expect(html).toContain("已命名");
    expect(html).toContain("0 / 9 项满足");
    expect(html).toContain("2</td><td>4</td>");
    expect(client.getQueryCache().getAll()).toHaveLength(1);
  });

  it("keeps IDs on a lookup miss and never sends nonnumeric IDs", () => {
    const client = new QueryClient();
    const html = render(client, [skill("3300", "#"), skill("3301&ids=4", "")]);
    expect(html).toContain("#3300");
    expect(client.getQueryCache().getAll().map(q => q.queryKey)).toEqual([key(["3300"])]);
  });

  it("caps each SDE query at 512 types", () => {
    const client = new QueryClient();
    const ids = Array.from({ length: 513 }, (_, i) => String(i + 1));
    render(client, ids.map(id => skill(id, "")));
    expect(client.getQueryCache().getAll().map(q => q.queryKey)).toEqual([
      key(ids.slice(0, 512)), key(["513"]),
    ]);
  });
});
