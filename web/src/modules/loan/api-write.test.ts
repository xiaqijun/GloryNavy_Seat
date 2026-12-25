import { afterEach, describe, expect, it, vi } from "vitest";
import { APIError } from "@/lib/http";
import {
  addAdminFunding,
  createApplication,
  createContribution,
  review,
} from "./api";

afterEach(() => vi.unstubAllGlobals());

describe("loan write responses", () => {
  it.each([
    ["borrow", () => createApplication("csrf", {})],
    ["lend", () => createContribution("csrf", {})],
    ["review", () => review("csrf", "7", { state: "approved", version: 1 })],
  ] as const)(
    "preserves structured errors on %s without retrying",
    async (_, write) => {
      const fetcher = vi.fn(async () =>
        Response.json(
          {
            error: { code: "loan_limit_exceeded", message: "Over limit" },
            request_id: "request-a",
          },
          { status: 409 },
        ),
      );
      vi.stubGlobal("fetch", fetcher);
      const request = write();
      await expect(request).rejects.toBeInstanceOf(APIError);
      await expect(request).rejects.toMatchObject({
        code: "loan_limit_exceeded",
        status: 409,
        requestId: "request-a",
        message: "Over limit",
      });
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps the HTTP status and header id if JSON is unavailable", async () => {
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response("gateway", {
          status: 502,
          headers: { "X-Request-ID": "request-b" },
        }),
    );
    await expect(createApplication("csrf", {})).rejects.toMatchObject({
      status: 502,
      requestId: "request-b",
    });
  });

  it("rejects malformed creation receipts but accepts writes returning a pool summary", async () => {
    const data = {
      pending_minor: 0,
      funded_minor: 1,
      cash_minor: 1,
      reserved_minor: 0,
      available_minor: 1,
    };
    vi.stubGlobal("fetch", async () =>
      Response.json({ data, request_id: "request-c" }),
    );
    await expect(createApplication("csrf", {})).rejects.toMatchObject({
      status: 200,
      requestId: "request-c",
    });
    await expect(createContribution("csrf", {})).rejects.toMatchObject({
      status: 200,
      requestId: "request-c",
    });
    await expect(addAdminFunding("csrf", {})).resolves.toEqual(data);
  });

  it("keeps successful loan ids as decimal strings", async () => {
    const data = { id: "9007199254741993" };
    vi.stubGlobal("fetch", async () => Response.json({ data }));
    await expect(createApplication("csrf", {})).resolves.toEqual(data);
    await expect(createContribution("csrf", {})).resolves.toEqual(data);
  });
});
