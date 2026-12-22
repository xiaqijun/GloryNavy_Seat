import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Distribution } from "./distribution";

describe("Distribution", () => {
  it("puts a shared unit in the heading and keeps it in each tooltip", () => {
    const html = renderToStaticMarkup(
      <Distribution
        title="本页借款本金"
        headingUnit="ISK"
        points={[{ label: "#2 · 30 天", value: 1000000.25 }]}
      />,
    );
    expect(html).toContain("<small>ISK</small>");
    expect(html).toContain("<b>1,000,000.25</b>");
    expect(html).toContain('title="#2 · 30 天 · 1,000,000.25 ISK"');
  });

  it("preserves different units and signed LP returns without a shared heading unit", () => {
    const html = renderToStaticMarkup(
      <Distribution
        title="本页单位收益"
        points={[
          { label: "A", value: -11.25, unit: "ISK/LP" },
          { label: "B", value: 7, unit: "ISK/CONCORD LP" },
        ]}
      />,
    );
    expect(html).toContain("<h2>本页单位收益</h2>");
    expect(html).toContain("<b>-11.25 ISK/LP</b>");
    expect(html).toContain("<b>7 ISK/CONCORD LP</b>");
    expect(html).toContain('data-negative="true"');
  });

  it("keeps counts unitless and handles a period without usable data", () => {
    const html = renderToStaticMarkup(
      <Distribution title="本页损失趋势" points={[{ label: "01/01", value: 0 }]} />,
    );
    expect(html).toContain('title="01/01 · 0"');
    expect(html).toContain("<b>0</b>");
    const empty = renderToStaticMarkup(
      <Distribution title="本页借款本金" headingUnit="ISK" points={[]} />,
    );
    expect(empty).toContain("暂无数据");
    expect(empty).not.toContain("<ol>");
  });
});
