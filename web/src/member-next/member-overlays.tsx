import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import { Button } from "./basic-controls";
import { Dialog } from "radix-ui";
import type { OverlayProps } from "@/components/ui/overlay-context";
import { msg } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { usePhoneControls } from "./use-phone-controls";
import "./member-overlays.css";

const Desktop = lazy(() => import("./desktop-overlay"));
const Phone = lazy(() => import("./phone-overlay"));

export function MemberModal(props: OverlayProps) {
  const phone = usePhoneControls();
  // A breakpoint change must not remount forms, including uncontrolled fields.
  // CSS follows the viewport now. Choose a new renderer only on the next open.
  const [Frame] = useState(() => (phone ? Phone : Desktop));
  const host = useRef<HTMLDivElement>(null);
  const {
    busy = false,
    close,
    title,
    titleExtra,
    presentation = "modal",
    size = "form",
  } = props;
  const layout = phone && size === "compact" ? "modal" : presentation;
  const behavior = {
    onEscapeKeyDown(event: KeyboardEvent) {
      if (busy) event.preventDefault();
      else props.onEscapeKeyDown?.(event);
    },
    onPointerDownOutside(event: Event) {
      if (busy) event.preventDefault();
    },
  };
  const panel: FrameProps["panel"] = (content, role) => (
    <Dialog.Content
      {...behavior}
      asChild
      role={role}
      className={cn("ui-dialog-surface ui-modal", props.className)}
      data-size={size}
      aria-describedby={undefined}
      aria-busy={busy}
      onOpenAutoFocus={(event) => {
        const element = event.currentTarget;
        if (!(element instanceof HTMLElement)) return;
        const heading = element.querySelector<HTMLElement>(
          ".ui-modal-header h2",
        );
        if (heading) {
          event.preventDefault();
          heading.focus({ preventScroll: true });
        }
      }}
      onCloseAutoFocus={props.restoreFocus}
    >
      {content}
    </Dialog.Content>
  );
  const loading = (
    <Dialog.Content
      {...behavior}
      className="ui-dialog-surface mn-overlay-loading"
      aria-busy
      onCloseAutoFocus={(event) => {
        // A loaded panel takes focus. Only return to the opener on dismissal.
        if (host.current) event.preventDefault();
        else props.restoreFocus(event);
      }}
    >
      <Dialog.Title>{title}</Dialog.Title>
      <Dialog.Description role="status">{msg("正在读取")}</Dialog.Description>
      <Button variant="outline" disabled={busy} onClick={close}>
        {msg("取消")}
      </Button>
    </Dialog.Content>
  );
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="ui-dialog-overlay" />
        <div
          ref={host}
          className="mn-overlay-host"
          data-presentation={layout}
          data-size={size}
        >
          <Suspense fallback={loading}>
            <Frame
              {...props}
              titleNode={
                <Dialog.Title tabIndex={-1}>
                  {title}
                  {titleExtra}
                </Dialog.Title>
              }
              panel={panel}
            />
          </Suspense>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export type FrameProps = OverlayProps & {
  titleNode: ReactNode;
  panel: (content: ReactNode, role: "dialog" | "presentation") => ReactNode;
};
