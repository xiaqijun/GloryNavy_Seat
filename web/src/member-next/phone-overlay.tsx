import CenterPopup from "antd-mobile/es/components/center-popup";
import Popup from "antd-mobile/es/components/popup";
import { X } from "lucide-react";
import { msg } from "@/lib/i18n";
import { Button } from "./basic-controls";
import type { FrameProps } from "./member-overlays";

export default function PhoneOverlay({
  size,
  busy,
  close,
  children,
  titleNode,
  footer,
  panel,
}: FrameProps) {
  const shared = {
    visible: true,
    mask: false,
    getContainer: null,
    disableBodyScroll: false,
    bodyClassName: "mn-phone-panel",
  };
  const content = panel(
    <section>
      <header className="ui-modal-header">
        {titleNode}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={msg("关闭")}
          onClick={close}
          disabled={busy}
        >
          <X size={18} aria-hidden />
        </Button>
      </header>
      <div className="ui-modal-body">{children}</div>
      {footer && <footer className="ui-modal-footer">{footer}</footer>}
    </section>,
    "dialog",
  );
  if (size === "compact") {
    return <CenterPopup {...shared}>{content}</CenterPopup>;
  }
  return (
    <Popup {...shared} position="right">
      {content}
    </Popup>
  );
}
