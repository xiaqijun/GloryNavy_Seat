import { useSyncExternalStore } from "react";
import { phoneQuery } from "./navigation";

// Reuse one media query across the document, including portaled controls.
const phone =
  typeof window !== "undefined" ? window.matchMedia?.(phoneQuery) : undefined;
function subscribe(notify: () => void) {
  phone?.addEventListener("change", notify);
  return () => phone?.removeEventListener("change", notify);
}
const isPhone = () => phone?.matches ?? false;
export function usePhoneControls() {
  return useSyncExternalStore(subscribe, isPhone, () => false);
}
