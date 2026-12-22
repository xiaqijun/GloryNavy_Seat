import type { KeyboardEvent } from "react";

// Native links and buttons retain Tab, Enter and Space. Only the local group
// handles movement, never shortcuts, IME composition or an event from a portal.
export function plainKey(event: KeyboardEvent<HTMLElement>) {
  return (
    !event.defaultPrevented &&
    !event.nativeEvent.isComposing &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    event.currentTarget.contains(event.target as Node)
  );
}

export function available(element: HTMLElement) {
  return (
    !element.matches(":disabled, [aria-disabled=true]") &&
    element.getClientRects().length > 0
  );
}

export function focusItem(element?: HTMLElement | null) {
  if (!element || !available(element)) return;
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: "nearest", inline: "nearest" });
}

export function moveFocus(
  event: KeyboardEvent<HTMLElement>,
  selector: string,
  axis: "vertical" | "horizontal" = "vertical",
  wrap = false,
  group: HTMLElement = event.currentTarget,
) {
  if (!plainKey(event)) return;
  const { key, target } = event;
  const previous = axis === "vertical" ? "ArrowUp" : "ArrowLeft";
  const next = axis === "vertical" ? "ArrowDown" : "ArrowRight";
  if (key !== previous && key !== next && key !== "Home" && key !== "End")
    return;
  if (!(target instanceof HTMLElement) || !target.matches(selector)) return;
  const items = Array.from(
    group.querySelectorAll<HTMLElement>(selector),
  ).filter(available);
  const index = items.indexOf(target);
  if (index === -1) return;
  event.preventDefault();
  const to =
    key === "Home"
      ? 0
      : key === "End"
        ? items.length - 1
        : index + (key === next ? 1 : -1);
  focusItem(items[wrap ? (to + items.length) % items.length : to]);
}
