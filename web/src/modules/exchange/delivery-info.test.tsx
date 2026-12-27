import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import type { Order } from "./rewards-api";
import { DeliveryInfo } from "./rewards-panel";

function renderDelivery(contracts: unknown) {
  // Queue summaries are partial orders until the detail request completes.
  const order = {
    id: "7",
    reference: "EX-20261223-000007",
    state: "pending",
    delivery: { status: "waiting_contract", contracts },
  } as Order;
  return renderToStaticMarkup(
    <ToastProvider>
      <DeliveryInfo order={order} copyReference={false} />
    </ToastProvider>,
  );
}

it("never announces a cancelled redemption as waiting for delivery", () => {
  const order = {
    id: "8", state: "cancelled", reference: "EX-8",
    delivery: { status: "waiting_contract", contracts: [{ id: "981" }] },
  } as Order;
  const html = renderToStaticMarkup(
    <ToastProvider>
      <DeliveryInfo order={order} copyReference={false} />
    </ToastProvider>,
  );
  expect(html).toContain("#981");
  expect(html).not.toContain("等待交付合同");
});

describe("exchange delivery in the approval queue", () => {
  it.each([null, undefined, []])("keeps the reference and status without contracts (%j)", contracts => {
    const html = renderDelivery(contracts);
    expect(html).toContain("EX-20261223-000007");
    expect(html).toContain("等待交付合同");
    expect(html).not.toContain("#");
  });

  it("shows the contract IDs after the detail arrives", () => {
    const html = renderDelivery([{ id: "817" }, { id: "818" }]);
    expect(html).toContain("#817 · #818");
  });
});
