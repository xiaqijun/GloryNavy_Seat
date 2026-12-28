import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { refreshApprovalQueue } from "./cache";

it("refreshes the mounted badge and discards pre-write pages only for this reviewer", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30000 } } });
  const key = ["approval", "queue", "reviewer"];
  const pending = [...key, "view=pending"];
  const past = [...key, "view=history"];
  const other = ["approval", "queue", "other", "view=pending"];
  const read = vi.fn(async () => 1);
  client.setQueryData(pending, 2);
  client.setQueryData(other, 7);
  const badge = new QueryObserver(client, { queryKey: pending, queryFn: read });
  const stop = badge.subscribe(() => {});
  try {
    let finish!: (value: number) => void;
    const inFlight = client.prefetchQuery({
      queryKey: past,
      queryFn: () => new Promise<number>((resolve) => { finish = resolve; }),
    });
    refreshApprovalQueue(client, "reviewer");
    finish(42);
    await inFlight;
    expect(client.getQueryData(past)).toBeUndefined();
    expect(client.getQueryData(other)).toBe(7);
    expect(client.getQueryState(other)?.isInvalidated).toBe(false);
    expect(read).toHaveBeenCalledTimes(1);
    expect(badge.getCurrentResult().data).toBe(1);
  } finally {
    stop();
    client.clear();
  }
});
