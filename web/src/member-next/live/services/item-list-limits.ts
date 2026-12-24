import { msg } from "@/lib/i18n";
import type { ClipboardEvent } from "react";

const utf8 = new TextEncoder();

// Large multiline insertions can stall Chromium's native editor even in a
// plain textarea. Keep native editing for short clips and replace just the
// selected range in one operation for bulk inventory pastes.
export function pasteItemList(
  event: ClipboardEvent<HTMLTextAreaElement>,
  change: (value: string) => void,
) {
  const field = event.currentTarget;
  if (field.readOnly || field.disabled || event.defaultPrevented) return;
  const text = event.clipboardData
    .getData("text/plain")
    .replace(/\r\n?/g, "\n");
  if (text.split("\n", 201).length <= 200) return;
  event.preventDefault();
  field.setRangeText(text, field.selectionStart, field.selectionEnd, "end");
  change(field.value);
}

// Market checks raw UTF-8 bytes before skipping empty lines.
export function appraisalListError(text: string) {
  if (text.length > 32768 || utf8.encode(text).length > 32768)
    return msg("物品清单不能超过 32,768 字节");
  if (text.split("\n").filter((line) => line.trim()).length > 100)
    return msg("清单过长，最多 100 行");
  // Escaped characters can exhaust the HTTP limit before the text limit.
  if (utf8.encode(JSON.stringify({ text })).length > 65536)
    return msg("清单过长，请拆分后估价");
  return "";
}

// Courier trims the outside only. Internal blank lines still count.
export function courierListError(text: string) {
  const list = text.trim();
  if (
    list.length > 100000 &&
    (list.length > 200000 || [...list].length > 100000)
  )
    return msg("物品清单不能超过 100,000 个字符");
  if (list.split("\n", 5001).length > 5000)
    return msg("物品清单不能超过 5,000 行");
  return "";
}
