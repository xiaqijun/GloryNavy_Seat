import { useEffect, useId, useMemo, useState } from "react";
import AntSelect, { type DefaultOptionType } from "antd/es/select";
import { Check, ChevronDown } from "lucide-react";
import type { SelectOption } from "@/components/ui/select";
import type { SelectControlProps } from "@/components/ui/select-context";
import { msg } from "@/lib/i18n";
import { filterOptions, groupOptions } from "./select-options";
import { useSelectTransition } from "./use-select-transition";

function desktopItem({
  leading,
  value,
  label,
}: SelectOption): DefaultOptionType {
  return {
    value,
    title: label,
    label: leading ? (
      <span className="ui-select-value">
        {leading}
        <span>{label}</span>
      </span>
    ) : (
      label
    ),
  };
}

export default function DesktopSelect({
  id: fieldId,
  className,
  label,
  value,
  options,
  onValueChange,
  onCloseAutoFocus,
  disabled,
  placeholder,
  searchable,
  autoFocus,
  required,
}: SelectControlProps) {
  const generatedId = useId();
  const id = fieldId ?? generatedId;
  const [open, setOpen] = useState(false);
  const transitionName = useSelectTransition();
  const [search, setSearch] = useState("");
  const items = useMemo(
    () =>
      groupOptions(filterOptions(options, search)).flatMap<DefaultOptionType>(
        ({ label, options }) =>
          label
            ? [{ label, options: options.map(desktopItem) }]
            : options.map(desktopItem),
      ),
    [options, search],
  );
  const hasValue = options.some((option) => option.value === value);
  const expanded = open && !disabled;
  if (open && disabled) {
    setOpen(false);
    setSearch("");
  }

  useEffect(() => {
    if (!expanded) return;
    // Radix dialogs listen on the document in capture phase. Dismiss only
    // this menu. Tab moves on without committing the highlighted option.
    function key(event: KeyboardEvent) {
      if (!(event.target instanceof HTMLInputElement) || event.target.id !== id)
        return;
      if (event.isComposing || event.keyCode === 229) {
        if (event.key === "Enter" || event.key === "Escape")
          event.stopPropagation();
        return;
      }
      if (event.key !== "Escape" && event.key !== "Tab") return;
      if (event.key === "Escape") event.preventDefault();
      event.stopPropagation();
      setSearch("");
      setOpen(false);
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [expanded, id]);

  return (
    <AntSelect<string>
      id={id}
      autoFocus={autoFocus}
      aria-required={required}
      transitionName={transitionName}
      aria-label={label}
      className={className}
      classNames={{
        popup: { root: "mn-select-menu" },
        content: "mn-select-content",
      }}
      data-state={expanded ? "open" : "closed"}
      disabled={disabled}
      open={expanded}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setSearch("");
          onCloseAutoFocus?.(new Event("closeAutoFocus", { cancelable: true }));
        }
      }}
      options={items}
      value={hasValue ? value : null}
      placeholder={placeholder}
      onChange={(next) => {
        if (next !== value) onValueChange(next);
      }}
      suffix={
        <ChevronDown className="ui-select-chevron" size={16} aria-hidden />
      }
      menuItemSelectedIcon={<Check size={14} aria-hidden />}
      showSearch={
        searchable
          ? {
              searchValue: search,
              onSearch: setSearch,
              filterOption: false,
            }
          : false
      }
      notFoundContent={<div role="status">{msg("没有匹配的选项")}</div>}
      virtual={false}
      popupMatchSelectWidth={false}
      listHeight={264}
      listItemHeight={44}
    />
  );
}
