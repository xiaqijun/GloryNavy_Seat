import Drawer from "antd/es/drawer";
import Modal from "antd/es/modal";
import { X } from "lucide-react";
import { msg } from "@/lib/i18n";
import type { FrameProps } from "./member-overlays";

export default function DesktopOverlay({
  presentation = "modal",
  busy = false,
  children,
  titleNode,
  footer,
  panel,
  close,
}: FrameProps) {
  // Radix owns the single mask, scroll lock, Escape and focus stack. Ant renders
  // the visible panel inline, so nested selectors share that same stack.
  const shared = {
    open: true,
    mask: false,
    keyboard: false,
    getContainer: false as const,
    focusable: { trap: false, focusTriggerAfterClose: false },
    title: titleNode,
    footer: footer ?? null,
    closeIcon: <X size={18} role="img" aria-label={msg("关闭")} />,
    classNames: {
      header: "ui-modal-header",
      body: "ui-modal-body",
      footer: "ui-modal-footer",
      close: "mn-overlay-close",
    },
  };
  const dismiss = () => {
    if (!busy) close();
  };
  if (presentation !== "modal") {
    return (
      <Drawer
        {...shared}
        placement="right"
        closable={{ disabled: busy, placement: "end" }}
        autoFocus={false}
        push={false}
        motion={{ motionAppear: false, motionEnter: false, motionLeave: false }}
        size="var(--drawer-width)"
        onClose={dismiss}
        drawerRender={(node) => panel(node, "dialog")}
      >
        {children}
      </Drawer>
    );
  }
  // Modal already labels its outer element as the dialog.
  return (
    <Modal
      {...shared}
      closable={{ disabled: busy, "aria-label": msg("关闭") }}
      scrollLock={false}
      transitionName=""
      maskTransitionName=""
      width="fit-content"
      onCancel={dismiss}
      modalRender={(node) => panel(node, "presentation")}
    >
      {children}
    </Modal>
  );
}
