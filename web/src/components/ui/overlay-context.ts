import {
  createContext,
  type ComponentType,
  type ReactNode,
  type RefObject,
} from "react";

export type ModalProps = {
  title: string;
  titleExtra?: ReactNode;
  close: () => void;
  children: ReactNode;
  footer?: ReactNode;
  busy?: boolean;
  className?: string;
  size?: "compact" | "form";
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
  presentation?: "modal" | "drawer" | "wide-drawer";
};

export type OverlayProps = ModalProps & {
  restoreFocus: (event: Event) => void;
};

// Only member pages and their previews opt into the Ant implementations.
export const OverlayControl = createContext<{
  Modal: ComponentType<OverlayProps>;
  Button: ComponentType<{
    type: "button" | "submit";
    variant: "default" | "outline" | "destructive";
    children: ReactNode;
    form?: string;
    disabled?: boolean;
    autoFocus?: boolean;
    "aria-busy"?: boolean;
    onClick?: () => void;
  }>;
} | null>(null);
