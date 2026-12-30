import { getLocale, msg } from "@/lib/i18n";

// Prototype-only vocabulary. Keep the live dictionary untouched during design review.
export function t(zh: string, en: string) {
  return getLocale() === "en" ? en : msg(zh);
}
