import { useId, useRef, type ReactNode } from "react";
import Input from "antd/es/input";
import { FormInput } from "@/components/ui/form-fields";
import type { FormInputProps } from "@/components/ui/form-context";
import MobileInput from "antd-mobile/es/components/input";
import {
  CircleAlert,
  FileSearch,
  ShieldAlert,
  LoaderCircle,
  Search,
  X,
} from "lucide-react";
import { msg } from "@/lib/i18n";
import { Modal } from "@/components/ui/dialog";
import { Action, Button, StatusTag } from "./basic-controls";
import { usePhoneControls } from "./use-phone-controls";
export { Button, Modal };
export { ConfirmDialog } from "@/components/ui/dialog";
export { ToastProvider } from "@/components/ui/toast";
export { Select } from "@/components/ui/select";

export function Panel({
  title,
  actions,
  children,
  className = "",
}: {
  title: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={"mn-card " + className}>
      <header className="mn-row">
        <h2>{title}</h2>
        {actions}
      </header>
      {children}
    </section>
  );
}

export function SearchBox({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const common = {
    type: "text",
    inputMode: "search" as const,
    placeholder: label,
    "aria-label": label,
    value,
  };
  const phone = usePhoneControls();
  return (
    <div className="mn-search" ref={root}>
      <Search size={17} aria-hidden />
      {phone ? (
        <MobileInput {...common} onChange={onChange} />
      ) : (
        <Input
          {...common}
          variant="borderless"
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {value && (
        <button
          type="button"
          className="mn-icon"
          aria-label={msg("清空搜索")}
          onClick={() => {
            onChange("");
            root.current?.querySelector("input")?.focus();
          }}
        >
          <X />
        </button>
      )}
    </div>
  );
}

export function TextField({
  label,
  error,
  id,
  ...props
}: FormInputProps & { label: string; error?: string }) {
  const auto = useId();
  const key = id ?? auto;
  return (
    <div className="mn-field">
      <label htmlFor={key}>{label}</label>
      <FormInput
        {...props}
        id={key}
        aria-invalid={error ? true : (props["aria-invalid"] ?? false)}
        aria-describedby={
          [props["aria-describedby"], error && key + "-error"]
            .filter(Boolean)
            .join(" ") || undefined
        }
      />
      {error && (
        <small id={key + "-error"} role="alert">
          {error}
        </small>
      )}
    </div>
  );
}

export function Segments<T extends string>({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: readonly { id: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="mn-segments" role="group" aria-label={label}>
      {items.map((i) => (
        <Action
          type="button"
          className="mn-choice"
          aria-pressed={i.id === value}
          key={i.id}
          onClick={() => onChange(i.id)}
        >
          {i.label}
          {i.count != null && <span className="mn-count">{i.count}</span>}
        </Action>
      ))}
    </div>
  );
}

export type Tone = "gold" | "mint" | "rose" | "iris" | "blue" | "plain";
export function Status({
  tone,
  children,
}: {
  tone: Tone;
  children: ReactNode;
}) {
  return <StatusTag tone={tone}>{children}</StatusTag>;
}
const icons = {
  loading: LoaderCircle,
  empty: FileSearch,
  error: CircleAlert,
  denied: ShieldAlert,
};
export type ViewState = keyof typeof icons;
export function StateBlock({
  state,
  title,
  action,
  onAction,
}: {
  state: ViewState;
  title: string;
  action?: string;
  onAction?: () => void;
}) {
  const Icon = icons[state];
  return (
    <div className="mn-state" role={state === "error" ? "alert" : "status"}>
      <Icon
        aria-hidden="true"
        size={30}
        className={state === "loading" ? "mn-spinner" : undefined}
      />
      <span>{title}</span>
      {action && onAction && (
        <Button variant="outline" onClick={onAction}>
          {action}
        </Button>
      )}
    </div>
  );
}

export function DetailDrawer({
  wide,
  ...props
}: Omit<
  React.ComponentProps<typeof Modal>,
  "className" | "size" | "presentation"
> & { wide?: boolean }) {
  return (
    <Modal
      {...props}
      presentation={wide ? "wide-drawer" : "drawer"}
      className="mn-detail"
    />
  );
}
export function Facts({ items }: { items: readonly [string, ReactNode][] }) {
  return (
    <dl className="mn-facts">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
