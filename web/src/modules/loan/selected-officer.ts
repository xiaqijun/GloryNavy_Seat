import type { Character } from "./api";

export function selectedOfficer(officers: Character[], value: string) {
  return officers.find(c => c.id === value) ?? officers.find(c => c.is_main) ?? officers[0];
}
