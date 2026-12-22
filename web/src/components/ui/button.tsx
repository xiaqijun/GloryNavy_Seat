import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { Slot } from "radix-ui";
import { ActionControl } from "./action-context";

type ButtonVariant = "default" | "destructive" | "outline" | "secondary" | "ghost" | "link";

const buttonSizes = cva(
  "ui-button button-motion inline-flex shrink-0 items-center justify-center gap-2 text-sm font-medium text-center disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      size: {
        default:
          "min-h-11 h-auto max-w-full whitespace-normal break-words px-4 py-2 has-[>svg]:px-3",
        xs: "h-6 gap-1 px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 px-3 has-[>svg]:px-2.5",
        lg: "h-10 px-6 has-[>svg]:px-4",
        icon: "size-11",
        "icon-xs": "size-6 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      size: "default",
    },
  },
);

export type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonSizes> & {
    variant?: ButtonVariant | null;
    asChild?: boolean;
  };

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: ButtonProps) {
  const member = React.useContext(ActionControl);
  if (member && !asChild) {
    return (
      <member.Button
        {...props}
        variant={variant}
        size={size}
        className={className}
      />
    );
  }
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonSizes({ size, className }), member && "mn-button")}
      {...props}
    />
  );
}

export { Button };
