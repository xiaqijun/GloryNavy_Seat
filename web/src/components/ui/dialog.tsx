import { msg } from "@/lib/i18n";
import { OverlayControl, type ModalProps } from "./overlay-context";
import { useDialogAction } from "./use-dialog-action";
import { useContext, useState, type ReactNode, type RefObject } from "react";
import { AlertDialog, Dialog } from "radix-ui";
import { X } from "lucide-react";
import { Button } from "./button";
import { cn } from "@/lib/utils";
import "./dialog.css";

function useReturnFocus(returnFocusRef?: RefObject<HTMLElement | null>) {
  const [opener] = useState(() => document.activeElement);
  return (event: Event) => {
    let target = returnFocusRef?.current ?? opener;
    if (
      target instanceof HTMLElement &&
      !target.isConnected &&
      target.dataset.mnTrigger
    ) {
      // The phone breakpoint can replace the underlying button. Only restore
      // to the same component, never a different action with a similar label.
      target = document.querySelector(
        `[data-mn-trigger="${CSS.escape(target.dataset.mnTrigger)}"]`,
      );
    }
    if (
      target instanceof HTMLElement &&
      target !== document.body &&
      target.isConnected
    ) {
      event.preventDefault();
      target.focus();
    }
  };
}

export function Modal(props: ModalProps) {
  const member = useContext(OverlayControl);
  const restoreFocus = useReturnFocus(props.returnFocusRef);
  if (member) return <member.Modal {...props} restoreFocus={restoreFocus} />;

  const {
    title,
    titleExtra,
    close,
    children,
    footer,
    busy = false,
    className,
    size = "form",
    onEscapeKeyDown,
  } = props;
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="ui-dialog-overlay" />
        <Dialog.Content
          className={cn("ui-dialog-surface ui-modal", className)}
          data-size={size}
          aria-describedby={undefined}
          aria-busy={busy}
          onOpenAutoFocus={(event) => {
            // Focusing the close icon opens its tooltip, which consumes the first Escape.
            const panel = event.currentTarget;
            if (
              !(panel instanceof HTMLElement) ||
              !panel.closest("[data-member-ui]")
            )
              return;
            const heading = panel.querySelector<HTMLElement>(
              ".ui-modal-header h2",
            );
            if (heading) {
              event.preventDefault();
              heading.focus({ preventScroll: true });
            }
          }}
          onCloseAutoFocus={restoreFocus}
          onEscapeKeyDown={(e) => {
            if (busy) e.preventDefault();
            else onEscapeKeyDown?.(e);
          }}
          onPointerDownOutside={(e) => {
            if (busy) e.preventDefault();
          }}
        >
          <header className="ui-modal-header">
            <Dialog.Title tabIndex={-1}>
              {title}
              {titleExtra}
            </Dialog.Title>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={msg("关闭")}
              onClick={close}
              disabled={busy}
            >
              <X size={18} aria-hidden="true" />
            </Button>
          </header>
          <div className="ui-modal-body">{children}</div>
          {footer && <footer className="ui-modal-footer">{footer}</footer>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ConfirmDialog({
  title,
  description,
  busy: submitting = false,
  destructive = true,
  error,
  onConfirm,
  onClose,
  confirmLabel = msg("确认"),
  returnFocusRef,
}: {
  title: string;
  description: ReactNode;
  destructive?: boolean;
  busy?: boolean;
  error?: string;
  onConfirm: () => void;
  onClose: () => void;
  confirmLabel?: string;
  returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  const restoreFocus = useReturnFocus(returnFocusRef);
  const Action = useContext(OverlayControl)?.Button ?? Button;
  const { busy, run } = useDialogAction(submitting);
  return (
    <AlertDialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="ui-dialog-overlay" />
        <AlertDialog.Content
          className="ui-dialog-surface ui-confirm"
          onOpenAutoFocus={(event) => {
            const panel = event.currentTarget;
            if (!(panel instanceof HTMLElement)) return;
            event.preventDefault();
            panel
              .querySelector<HTMLElement>(".ui-dialog-actions button")
              ?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={restoreFocus}
          aria-busy={busy}
          onEscapeKeyDown={(e) => {
            if (busy) e.preventDefault();
          }}
        >
          <AlertDialog.Title>{title}</AlertDialog.Title>
          <AlertDialog.Description className="ui-dialog-description">
            {description}
          </AlertDialog.Description>
          {error && (
            <p role="alert" className="ui-dialog-error">
              {error}
            </p>
          )}
          <div className="ui-dialog-actions">
            <Action
              type="button"
              variant="outline"
              disabled={busy}
              onClick={onClose}
            >
              {msg("取消")}
            </Action>
            <Action
              type="button"
              variant={destructive ? "destructive" : "default"}
              disabled={busy}
              aria-busy={busy}
              onClick={() => void run(onConfirm)}
            >
              {busy ? msg("正在处理") : confirmLabel}
            </Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
