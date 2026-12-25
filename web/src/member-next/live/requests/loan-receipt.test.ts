import { submitNewLoan } from "./loan-validation";
import { createApplication, createContribution } from "@/modules/loan/api";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

it("uses a structured rejection even if its text suggests an outage", async () => {
  const unknown = vi.fn();
  vi.stubGlobal("fetch", async () =>
    Response.json(
      {
        error: { code: "loan_forbidden", message: "贷款服务暂不可用" },
        request_id: "denied",
      },
      { status: 403 },
    ),
  );
  await expect(
    submitNewLoan(() => createApplication("csrf", {}), unknown),
  ).rejects.toMatchObject({
    code: "loan_forbidden",
    status: 403,
    requestId: "denied",
  });
  expect(unknown).not.toHaveBeenCalled();
});

it.each([200, 408, 502, 503])(
  "blocks repeat creation on uncertain status %i",
  async (status) => {
    const unknown = vi.fn();
    const send = vi.fn(async () =>
      Response.json(
        {
          error: {
            code: "loan_unavailable",
            message: "Unexpected server reply",
          },
          request_id: "undecided",
        },
        { status },
      ),
    );
    vi.stubGlobal("fetch", send);
    await expect(
      submitNewLoan(() => createContribution("csrf", {}), unknown),
    ).rejects.toMatchObject({
      status,
      requestId: "undecided",
    });
    expect(unknown).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledOnce();
  },
);
