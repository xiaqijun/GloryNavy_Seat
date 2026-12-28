import type { QueryClient } from "@tanstack/react-query";

export function refreshApprovalQueue(client: QueryClient, user: string) {
  const queryKey = ["approval", "queue", user];
  // A prefetch started before a write can otherwise put its old page back
  // into the cache after invalidation. Keep active lists mounted while loading.
  client.removeQueries({ queryKey, predicate: (q) => !q.getObserversCount() });
  void client.cancelQueries({ queryKey, type: "active" });
  void client.invalidateQueries({ queryKey });
}
