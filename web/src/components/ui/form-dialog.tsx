import { OverlayControl, type ModalProps } from "./overlay-context";
import { useDialogAction } from "./use-dialog-action";
import {
  useContext,
  useId,
  type FormEventHandler,
  type ReactNode,
  type RefObject,
} from "react";
import { msg } from "@/lib/i18n";
import { Modal } from "./dialog";
import { Button } from "./button";

// Short business forms share the existing Modal and keep actions outside scrolling content.
export function FormDialog({
  title,
  formLabel = title,
  close,
  busy: submitting = false,
  disabled = false,
  submitLabel = msg("保存"),
  destructive = false,
  size = "compact",
  presentation,
  className,
  children,
  extraActions,
  onSubmit,
  showSubmit = true,
  returnFocusRef,
}: {
  title: string;
  formLabel?: string;
  close: () => void;
  busy?: boolean;
  disabled?: boolean;
  submitLabel?: string;
  destructive?: boolean;
  size?: "compact" | "form";
  presentation?: ModalProps["presentation"];
  className?: string;
  children: ReactNode;
  extraActions?: ReactNode;
  onSubmit: FormEventHandler<HTMLFormElement>;
  showSubmit?: boolean;
  returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  const id = useId();
  const Action = useContext(OverlayControl)?.Button ?? Button;
  const { busy, run } = useDialogAction(submitting);
  return (
    <Modal
      title={title}
      close={close}
      busy={busy}
      size={size}
      presentation={presentation}
      returnFocusRef={returnFocusRef}
      footer={
        <>
          {extraActions}
          <Action
            type="button"
            variant="outline"
            disabled={busy}
            autoFocus={destructive}
            onClick={close}
          >
            {msg("取消")}
          </Action>
          {showSubmit && (
            <Action
              type="submit"
              form={id}
              variant={destructive ? "destructive" : "default"}
              disabled={busy || disabled}
              aria-busy={busy}
            >
              {busy ? msg("正在提交") : submitLabel}
            </Action>
          )}
        </>
      }
    >
      <form
        id={id}
        className={className}
        aria-label={formLabel}
        onSubmit={(e) => {
          e.preventDefault();
          if (showSubmit && !disabled) void run(() => onSubmit(e));
        }}
      >
        {children}
      </form>
    </Modal>
  );
}
