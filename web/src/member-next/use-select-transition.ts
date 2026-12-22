import { useSyncExternalStore } from "react";

const reduced =
  typeof window !== "undefined"
    ? window.matchMedia?.("(prefers-reduced-motion: reduce)")
    : undefined;

function subscribe(notify: () => void) {
  reduced?.addEventListener("change", notify);
  return () => reduced?.removeEventListener("change", notify);
}

// Skip the menu's animation lifecycle when CSS animationend is disabled.
// Toggling motion on the entire Ant provider would remount open forms.
export function useSelectTransition() {
  return useSyncExternalStore(
    subscribe,
    () => reduced?.matches ?? false,
    () => true,
  )
    ? ""
    : undefined;
}
