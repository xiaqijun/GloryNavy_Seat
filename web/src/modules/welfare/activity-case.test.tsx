import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Case } from "./api";
import { ActivityCaseContent } from "./activity-case";

const example = {
  id: "45",
  kind: "activity_31",
  state: "submitted",
  created_at: "2026-12-01T08:00:00Z",
  account_id: "actor",
  detail: {
    character_name: "Pilot 202",
    description: "North patrol",
    rule: { project_name: "Patrol" },
    supporting_contract_id: "235974270",
    image_count: 2,
    rewards: {
      coins_minor: 50000,
      items: [{ type_id: "2048", name: "Damage Control II", quantity: 3 }],
      fittings: [],
    },
  },
} as unknown as Case;

function render(item: Case, compact = false) {
  return renderToStaticMarkup(
    <ActivityCaseContent
      item={item}
      user="actor"
      manage={false}
      compact={compact}
      history={[{ created_at: item.created_at, note: "Test history" }]}
    />,
  );
}

describe("activity benefit dialogs", () => {
  it("shows the frozen bundle with private evidence and the supporting contract", () => {
    const html = render(example);
    for (const t of [
      "Pilot 202",
      "Patrol",
      "500",
      "Damage Control II",
      "Test history",
      "#235974270",
      "North patrol",
    ])
      expect(html).toContain(t);
    expect(html).toContain("/api/v1/welfare/cases/45/images/1");
    expect(html).toContain("/api/v1/welfare/cases/45/images/2");
    expect(html).not.toContain("/images/3");
  });
  it("keeps evidence accessible in a compact confirmation without repeating the log", () => {
    const html = render(example, true);
    expect(html).toContain("<details>");
    expect(html).toContain("Damage Control II");
    expect(html).toContain("#45");
    expect(html).toContain("#235974270");
    expect(html).not.toContain("Test history");
  });
  it("has no empty evidence section for older records without material", () => {
    const html = render(
      {
        ...example,
        detail: {
          ...example.detail,
          image_count: undefined,
          supporting_contract_id: "0",
          description: "",
        },
      },
      true,
    );
    expect(html).not.toContain("<details>");
    expect(html).not.toContain("#0");
    expect(html).toContain("Pilot 202");
  });
  it("preserves the cancellation reason during a review rollback", () => {
    const html = render(
      {
        ...example,
        state: "cancelled",
        detail: {
          ...example.detail,
          cancellation: {
            reason: "Wrong pilot",
            requested_at: example.created_at,
          },
        },
      },
      true,
    );
    expect(html).toContain("Wrong pilot");
  });
});
