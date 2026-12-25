import { QueryClient, useQuery, type FetchQueryOptions } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { MemberNavigation } from "../../navigation";
import { getOrders } from "@/modules/exchange/rewards-api";
import { useRequestData } from "./data";

vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tanstack/react-query")>(),
  useQuery: vi.fn(() => ({ isPending: true })),
}));
vi.mock("@/modules/exchange/rewards-api", () => ({ getOrders: vi.fn() }));

it("shares only the account's raw first order page between workbench panels", async () => {
  const client = new QueryClient();
  const nav = { byPath: new Map([["/exchange", true]]) } as unknown as MemberNavigation;
  const options = (account: string, recent: boolean) => {
    const spy = vi.mocked(useQuery);
    spy.mockClear();
    function QueryProbe() {
      useRequestData(account, nav, undefined, recent);
      return null;
    }
    renderToStaticMarkup(createElement(QueryProbe));
    const enabled = spy.mock.calls.filter(([q]) => q.enabled);
    expect(enabled).toHaveLength(1);
    return enabled[0][0] as FetchQueryOptions;
  };
  const first = { items: [], next_cursor: "42" };
  const last = { items: [], next_cursor: "" };
  vi.mocked(getOrders).mockResolvedValueOnce(first).mockResolvedValueOnce(first).mockResolvedValueOnce(last);
  try {
    const recent = options("a", true);
    const key = ["exchange", "orders", "a", false, ""];
    expect(recent.queryKey).toEqual(key);
    expect(options("b", true).queryKey).not.toEqual(key);
    const full = options("a", false);
    expect(full.queryKey).not.toEqual(key);
    const [cached, shared] = await Promise.all([
      client.fetchQuery(recent),
      client.fetchQuery({ queryKey: key, queryFn: () => getOrders(false, "") }),
    ]);
    expect(cached).toEqual(first);
    expect(shared).toEqual(first);
    expect(getOrders).toHaveBeenCalledTimes(1);
    expect(await client.fetchQuery(full)).toEqual([first, last]);
    expect(client.getQueryData(key)).toEqual(first);
  } finally {
    client.clear();
  }
});
