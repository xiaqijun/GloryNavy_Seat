import { lazy, Suspense } from "react";
import { ChevronDown } from "lucide-react";
import type { SelectControlProps } from "@/components/ui/select-context";
import { cn } from "@/lib/utils";
import { msg } from "@/lib/i18n";
import { usePhoneControls } from "./use-phone-controls";
import "./member-select.css";

const Desktop = lazy(() => import("./desktop-select"));
const Phone = lazy(() => import("./phone-select"));

export function MemberSelect(props: SelectControlProps) {
  const phone = usePhoneControls();
  const Control = phone ? Phone : Desktop;
  const selected = props.options.find((item) => item.value === props.value);
  const placeholder = props.placeholder ?? msg("请选择");
  const className = cn("ui-select-trigger mn-select", props.className);
  return (
    <Suspense
      key={phone ? "phone" : "desktop"}
      fallback={
        <button
          id={props.id}
          type="button"
          className={className}
          disabled
          aria-busy
          aria-label={props.label}
        >
          <span className="ui-select-value">
            {selected?.leading}
            <span>{selected?.label ?? placeholder}</span>
          </span>
          <ChevronDown size={16} className="ui-select-chevron" aria-hidden />
        </button>
      }
    >
      <Control {...props} className={className} placeholder={placeholder} />
    </Suspense>
  );
}
