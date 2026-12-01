// Adapted from Darwin UI 2.1.0 Card, copyright (c) 2025 Suraj Mandal.
// MIT license: /third-party/darwin-ui/LICENSE.
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function DarwinCard({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      {...props}
      className={cn(
        "rounded-[var(--darwin-card-radius,var(--radius-xl))] border border-border bg-card text-card-foreground",
        className,
      )}
    />
  );
}
