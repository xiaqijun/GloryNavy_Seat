import { useCallback, useRef, type KeyboardEvent } from "react";
import { focusItem, moveFocus } from "./keyboard";

// Row actions opt in. An editor, radio group or dropdown inside a cell must
// keep its native keys. A disabled choice is never a movement destination.
const sort = "[data-grid-sort]";
const open = '[data-grid-action="open"]';
const more = '[data-grid-action="more"]';
const actions = [open, more, '.mn-row-choice input[type="checkbox"]'];

export function gridKeyDown(event: KeyboardEvent<HTMLDivElement>) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target.matches(sort)) return moveFocus(event, sort, "horizontal");
  const selector = actions.find((action) => target.matches(action));
  if (selector) moveFocus(event, selector);
}

type GridFocus = { column: string } | { row: string; selector: string };

function capture(host: HTMLElement): GridFocus | null {
  const item = document.activeElement;
  if (!(item instanceof HTMLElement) || !host.contains(item)) return null;
  if (item.dataset.gridSort) return { column: item.dataset.gridSort };
  const row = item.closest<HTMLElement>("[data-row-key]")?.dataset.rowKey;
  const selector = actions.find((action) => item.matches(action));
  return row && selector ? { row, selector } : null;
}

function restore(host: HTMLElement, focus: GridFocus) {
  if ("column" in focus) {
    const buttons = host.querySelectorAll<HTMLElement>(sort);
    focusItem(
      Array.from(buttons).find((b) => b.dataset.gridSort === focus.column),
    );
    return;
  }
  const row = Array.from(
    host.querySelectorAll<HTMLElement>("[data-row-key]"),
  ).find((node) => node.dataset.rowKey === focus.row);
  const same = row?.querySelector<HTMLElement>(focus.selector);
  // A compact row can merge its title and chevron into a single open button.
  focusItem(
    same ?? (focus.selector === more ? row?.querySelector(open) : null),
  );
}

// Capture at the moment the old branch detaches. The new lazy renderer may
// take time to load, during which another part of the page can receive focus.
export function useGridFocus() {
  const host = useRef<HTMLDivElement>(null);
  const pending = useRef<GridFocus | null>(null);
  const attach = useCallback(() => {
    const focus = pending.current;
    pending.current = null;
    if (focus && host.current && document.activeElement === document.body)
      restore(host.current, focus);
    return () => {
      const node = host.current;
      pending.current = node ? capture(node) : null;
    };
  }, []);
  return { host, attach };
}
