import { createContext, type ComponentType } from "react";
import type { SelectProps } from "./select";

// Keep the public pages independent of the member bundle. A provider can
// replace both select controls, including those rendered through portals.
export type SelectControlProps = SelectProps & {
  id?: string;
  searchable?: boolean;
  autoFocus?: boolean;
  required?: boolean;
};
export const SelectControl =
  createContext<ComponentType<SelectControlProps> | null>(null);
