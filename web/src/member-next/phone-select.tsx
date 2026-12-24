import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Dialog } from "radix-ui";
import PickerView from "antd-mobile/es/components/picker-view";
import { Check, ChevronDown } from "lucide-react";
import type { SelectControlProps } from "@/components/ui/select-context";
import { msg } from "@/lib/i18n";
import { Action } from "./basic-controls";
import { plainKey } from "./keyboard";
import { SearchBox } from "./ui";
import { filterOptions, groupOptions } from "./select-options";

export default function PhoneSelect(props: SelectControlProps) {
  const { label, disabled, className, options, value, placeholder } = props;
  const selected = options.find((item) => item.value === value);
  const description = useId();
  const [open, setOpen] = useState(false);
  if (open && disabled) setOpen(false);
  return (
    <Dialog.Root open={open && !disabled} onOpenChange={setOpen}>
      <Dialog.Trigger
        id={props.id}
        type="button"
        role="combobox"
        autoFocus={props.autoFocus}
        aria-required={props.required}
        aria-label={label}
        aria-describedby={description}
        disabled={disabled}
        className={className}
      >
        <span className="ui-select-value" id={description}>
          {selected?.leading}
          <span>{selected?.label ?? placeholder}</span>
        </span>
        <ChevronDown size={16} className="ui-select-chevron" aria-hidden />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="mn-select-mask" />
        <PhoneOptions {...props} close={() => setOpen(false)} />
      </Dialog.Portal>
    </Dialog.Root>
  );
}

// Mount the draft inside the portal. Dismissing the sheet, rotating the
// device or leaving a form must not apply an unfinished filter.
function PhoneOptions({
  value,
  options,
  label,
  searchable,
  onCloseAutoFocus,
  onValueChange,
  close,
}: SelectControlProps & { close: () => void }) {
  const [draft, setDraft] = useState(value);
  const [search, setSearch] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const groups = useMemo(
    () => groupOptions(filterOptions(options, search)),
    [options, search],
  );
  const items = useMemo(
    () => groups.flatMap((group) => group.options),
    [groups],
  );
  const index = items.findIndex((o) => o.value === draft);
  // A fixed-height wheel is appropriate only for short, single-line choices.
  const wheel =
    !searchable &&
    index >= 0 &&
    items.length > 1 &&
    items.length <= 8 &&
    items.every((o) => !o.group && !o.leading && o.label.length <= 12);
  const active = index >= 0 ? id + "-" + index : undefined;

  useEffect(() => {
    if (!list.current || wheel) return;
    if (active)
      document.getElementById(active)?.scrollIntoView({ block: "nearest" });
    else list.current.scrollTop = 0;
  }, [active, search, wheel]);

  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (!plainKey(event) || event.nativeEvent.keyCode === 229) return;
    const input = event.target instanceof HTMLInputElement;
    if (!input && event.target !== list.current) return;
    const last = items.length - 1;
    let next = index;
    if (event.key === "ArrowDown") next = Math.min(index + 1, last);
    else if (event.key === "ArrowUp")
      next = index < 0 ? last : Math.max(index - 1, 0);
    else if (!input && event.key === "Home") next = 0;
    else if (!input && event.key === "End") next = last;
    else if (event.key === "Enter") next = Math.max(0, index);
    else return;
    event.preventDefault();
    if (items[next]) {
      setDraft(items[next].value);
      list.current?.focus({ preventScroll: true });
    }
  }

  function confirm() {
    if (index < 0) return;
    close();
    if (draft !== value) onValueChange(draft);
  }

  let row = 0;
  return (
    <Dialog.Content
      className="mn-select-sheet"
      aria-describedby={undefined}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        list.current?.focus({ preventScroll: true });
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      onKeyDown={move}
    >
      <header>
        <Action type="button" onClick={close}>
          {msg("取消")}
        </Action>
        <Dialog.Title>{label}</Dialog.Title>
        <Action type="button" disabled={index < 0} onClick={confirm}>
          {msg("确定")}
        </Action>
      </header>
      {searchable && (
        <SearchBox
          label={msg("搜索{0}", label)}
          value={search}
          onChange={setSearch}
        />
      )}
      {wheel ? (
        <div
          ref={list}
          tabIndex={0}
          role="spinbutton"
          aria-label={label}
          aria-valuemin={1}
          aria-valuemax={items.length}
          aria-valuenow={index + 1}
          aria-valuetext={items[index].label}
        >
          <div aria-hidden>
            <PickerView
              columns={[items]}
              value={[draft]}
              onChange={([next]) => {
                if (typeof next === "string") setDraft(next);
              }}
            />
          </div>
        </div>
      ) : (
        <div
          ref={list}
          className="mn-option-list ui-select-viewport"
          role="listbox"
          aria-label={label}
          aria-activedescendant={active}
          tabIndex={0}
        >
          {groups.map((group) => (
            <div
              key={group.label}
              role={group.label ? "group" : undefined}
              aria-label={group.label || undefined}
            >
              {group.label && (
                <div className="ui-select-group-label">{group.label}</div>
              )}
              {group.options.map((item) => {
                const current = draft === item.value;
                return (
                  <div
                    className="ui-select-item"
                    key={item.value}
                    id={id + "-" + row++}
                    role="option"
                    aria-selected={current}
                    data-state={current ? "checked" : undefined}
                    onClick={() => setDraft(item.value)}
                  >
                    {item.leading}
                    <span>{item.label}</span>
                    {current && (
                      <span className="ui-select-check">
                        <Check size={14} aria-hidden />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {!items.length && <div role="status">{msg("没有匹配的选项")}</div>}
    </Dialog.Content>
  );
}
