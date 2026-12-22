import { useId, type ReactNode } from "react";
import AntButton from "antd/es/button";
import AntTag from "antd/es/tag";
import MobileButton from "antd-mobile/es/components/button";
import MobileTag from "antd-mobile/es/components/tag";
import { Button as SlotButton, type ButtonProps } from "@/components/ui/button";
import { usePhoneControls } from "./use-phone-controls";

type ActionProps = Omit<ButtonProps, "asChild" | "size" | "color">;

// The mobile library exposes a handle in place of an HTMLButtonElement and
// only forwards a subset of DOM handlers. Preserve refs, titles and trigger
// events for tooltips, dialogs and menus by using the full Ant button there.
const mobileProps = new Set([
  "children",
  "className",
  "style",
  "disabled",
  "form",
  "tabIndex",
  "onClick",
  "onMouseDown",
  "onMouseUp",
  "onTouchStart",
  "onTouchEnd",
]);

function mobileCompatible(props: ActionProps) {
  return Object.keys(props).every(
    (key) =>
      mobileProps.has(key) ||
      key.startsWith("data-") ||
      key.startsWith("aria-"),
  );
}

// Both libraries render native buttons. Keep the submit target and explicit
// button types even when a footer is outside its form.
export function Action({
  type = "button",
  variant = "ghost",
  ref,
  ...props
}: ActionProps) {
  const plain = variant === "ghost" || variant === "link";
  const outlined = variant === "outline" || variant === "secondary";
  const danger = variant === "destructive";
  if (usePhoneControls() && !ref && mobileCompatible(props)) {
    return (
      <MobileButton
        {...props}
        type={type}
        color={danger ? "danger" : plain || outlined ? "default" : "primary"}
        fill={plain ? "none" : outlined ? "outline" : "solid"}
      />
    );
  }
  return (
    <AntButton
      {...props}
      ref={ref}
      htmlType={type}
      danger={danger}
      type={plain ? "text" : outlined ? "default" : "primary"}
    />
  );
}

export function Button({
  variant = "default",
  size = "default",
  className,
  asChild,
  ...props
}: ButtonProps) {
  // The desktop and phone controls use different DOM buttons.
  const triggerId = useId();
  // Router links must remain a single link, never a button around a link.
  if (asChild) {
    return (
      <SlotButton
        {...props}
        asChild
        variant={variant}
        size={size}
        className={className}
      />
    );
  }
  return (
    <Action
      {...props}
      variant={variant ?? "default"}
      data-slot="button"
      data-mn-trigger={triggerId}
      data-variant={variant ?? "default"}
      data-size={size ?? "default"}
      className={className ? "mn-button " + className : "mn-button"}
    />
  );
}

export function StatusTag({
  tone,
  children,
}: {
  tone: string;
  children: ReactNode;
}) {
  const Tag = usePhoneControls() ? MobileTag : AntTag;
  return (
    <Tag className="mn-status" data-tone={tone}>
      {children}
    </Tag>
  );
}
