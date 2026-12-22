import type { SelectOption } from "@/components/ui/select";
import { normalizeSearch } from "@/lib/use-search-draft";

// Groups follow their first occurrence. Ungrouped entries have no heading.
export function groupOptions(options: SelectOption[]) {
  const grouped = new Map<string, SelectOption[]>();
  for (const option of options) {
    const key = option.group ?? "";
    const items = grouped.get(key);
    if (items) items.push(option);
    else grouped.set(key, [option]);
  }
  return Array.from(grouped, ([label, options]) => ({ label, options }));
}

export function filterOptions(options: SelectOption[], search: string) {
  const term = normalizeSearch(search).toLocaleLowerCase();
  return term
    ? options.filter(
        ({ label, value }) =>
          normalizeSearch(label).toLocaleLowerCase().includes(term) ||
          value.toLocaleLowerCase().includes(term),
      )
    : options;
}
