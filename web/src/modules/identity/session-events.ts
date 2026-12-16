import type { QueryClient } from "@tanstack/react-query";
import { APIError } from "@/lib/http";

function channel() {
  try {
    return new BroadcastChannel("glorynavy.identity");
  } catch {
    // A restricted browser can still recheck on API failures or tab restore.
    return null;
  }
}

export function announceLogout() {
  const events = channel();
  events?.postMessage("logout");
  events?.close();
}

export function watchMemberSession(client: QueryClient) {
  const session = { queryKey: ["identity", "session"], exact: true } as const;
  const recheck = () => void client.refetchQueries(session);
  const onError = (error: unknown) => {
    if (error instanceof APIError && error.status === 401) {
      // Several panels can lose authorization at once. Share their session read.
      void client.refetchQueries(session, { cancelRefetch: false });
    }
  };
  const stopQueries = client.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "error") return;
    const [module, resource] = event.query.queryKey;
    if (module === "identity" && resource === "session") return;
    onError(event.action.error);
  });
  const stopMutations = client.getMutationCache().subscribe((event) => {
    if (event.type === "updated" && event.action.type === "error") {
      onError(event.action.error);
    }
  });
  const events = channel();
  // Only the server determines which account, if any, is still signed in.
  if (events) events.onmessage = ({ data }) => {
    if (data === "logout") recheck();
  };
  const onRestore = (event: PageTransitionEvent) => {
    if (event.persisted) recheck();
  };
  window.addEventListener("pageshow", onRestore);
  return () => {
    window.removeEventListener("pageshow", onRestore);
    events?.close();
    stopMutations();
    stopQueries();
  };
}
