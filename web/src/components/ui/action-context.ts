import { createContext, type ComponentType, type ReactNode } from "react";
import type { ButtonProps } from "./button";

type ChoiceBase = {
  checked: boolean;
  disabled?: boolean;
  className?: string;
  children?: ReactNode;
  id?: string;
  "aria-label"?: string;
  onChange: (checked: boolean) => void;
};

export type ChoiceProps = ChoiceBase &
  (
    | {
        type: "checkbox";
        value?: string;
        required?: boolean;
        indeterminate?: boolean;
      }
    | { type: "radio"; name: string; value: string }
    | { type: "switch" }
  );

// The public entry never imports the member libraries.
export const ActionControl = createContext<{
  Button: ComponentType<ButtonProps>;
  Choice: ComponentType<ChoiceProps>;
} | null>(null);
