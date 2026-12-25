import type { Character } from "@/modules/welfare/api";

export const requiredMark = (
  <span aria-hidden="true" className="ac-required">
    *
  </span>
);
export const pilots = (rows: Character[]) =>
  rows.map(({ id, name }) => ({ value: id, label: name }));
