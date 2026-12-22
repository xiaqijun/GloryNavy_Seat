import { createContext, type ComponentProps, type ComponentType } from "react";

// Keep the actual DOM event, validation attributes and ref across both entries.
// HTML size and prefix have different meanings on the Ant components.
export type FormInputProps = Omit<ComponentProps<"input">, "size" | "prefix">;
export type FormTextAreaProps = Omit<ComponentProps<"textarea">, "prefix">;

export type MultiChoiceProps = {
  label: string;
  placeholder: string;
  options: { value: string; label: string }[];
  value: string[];
  onValueChange: (value: string[]) => void;
  disabled?: boolean;
  limit: number;
  limitMessage: string;
};

export const FormControl = createContext<{
  MultiChoice: ComponentType<MultiChoiceProps>;
  Input: ComponentType<FormInputProps>;
  TextArea: ComponentType<FormTextAreaProps>;
} | null>(null);
