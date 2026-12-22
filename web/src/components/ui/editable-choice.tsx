import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Popover } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
import { msg } from "@/lib/i18n";
import { FormInput } from "./form-fields";
import "./editable-choice.css";

type Suggestion = {
  key: string;
  value: string;
  detail?: string;
  selected?: boolean;
};

// An option can carry a frozen identifier or fitting. Typing always emits
// plain text. Never infer a link from an equal name or a previous row index.
export function EditableChoice<T extends Suggestion>({
  label,
  value,
  maxLength,
  required,
  open,
  onOpenChange,
  busy,
  error,
  options,
  onChange,
}: {
  label: string;
  value: string;
  maxLength: number;
  required?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy?: boolean;
  error?: boolean;
  options: T[];
  onChange: (value: string, option?: T) => void;
}) {
  const inputID = useId();
  const listID = useId();
  const input = useRef<HTMLInputElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [active, setActive] = useState<string>();
  const [composing, setComposing] = useState(false);
  const waiting = composing || busy;
  const items = waiting || error ? [] : options;
  const index = items.findIndex((item) => item.key === active);
  const activeId = open && index >= 0 ? listID + "-" + index : undefined;

  useEffect(() => {
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const changeOpen = (next: boolean) => {
    setActive(undefined);
    onOpenChange(next);
  };
  const select = (item: T) => {
    if (input.current?.matches(":disabled")) return;
    onChange(item.value, item);
    changeOpen(false);
  };
  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (
      composing ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229
    )
      return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) onOpenChange(true);
      const next =
        event.key === "ArrowDown"
          ? Math.min(index + 1, items.length - 1)
          : index <= 0
            ? items.length - 1
            : index - 1;
      setActive(items[next]?.key);
    } else if (open && event.key === "Enter") {
      event.preventDefault();
      if (index >= 0) select(items[index]);
      else changeOpen(false);
    } else if (open && event.key === "Tab") {
      changeOpen(false);
    }
  };

  return (
    <div className="ui-choice-field">
      <label htmlFor={inputID}>{label}</label>
      <Popover.Root open={open} onOpenChange={changeOpen}>
        <Popover.Anchor asChild>
          <div ref={anchor} className="ui-choice-anchor">
            <FormInput
              ref={input}
              id={inputID}
              role="combobox"
              aria-expanded={open}
              aria-controls={open ? listID : undefined}
              aria-autocomplete="list"
              aria-activedescendant={activeId}
              value={value}
              maxLength={maxLength}
              required={required}
              autoComplete="off"
              placeholder={msg("输入搜索或自行填写")}
              onFocus={(event) => {
                // Keep the menu inside a modal's accessible and focus boundary
                // while escaping the body's scroll container.
                setHost(
                  event.currentTarget.closest<HTMLElement>('[role="dialog"]'),
                );
                changeOpen(true);
              }}
              onClick={() => {
                if (!open) changeOpen(true);
              }}
              onCompositionStart={() => {
                setComposing(true);
                setActive(undefined);
              }}
              onCompositionEnd={() => setComposing(false)}
              onKeyDown={keyDown}
              onChange={(event) => {
                setActive(undefined);
                onOpenChange(true);
                onChange(event.target.value);
              }}
            />
            <button
              type="button"
              aria-label={msg("显示选项")}
              tabIndex={-1}
              aria-expanded={open}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                input.current?.focus();
                changeOpen(!open);
              }}
            >
              <ChevronDown size={16} aria-hidden />
            </button>
          </div>
        </Popover.Anchor>
        <Popover.Portal container={host}>
          <Popover.Content
            id={listID}
            className="ui-choice-menu"
            role="listbox"
            aria-label={msg("{0}：{1}", label, msg("搜索"))}
            aria-busy={waiting}
            align="start"
            sideOffset={5}
            collisionPadding={12}
            hideWhenDetached
            onOpenAutoFocus={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}
            onInteractOutside={(event) => {
              if (anchor.current?.contains(event.target as Node))
                event.preventDefault();
            }}
            onEscapeKeyDown={(event) => {
              event.preventDefault();
              if (!composing && !event.isComposing && event.keyCode !== 229)
                changeOpen(false);
            }}
            onMouseDown={(event) => event.preventDefault()}
          >
            {items.map((item, i) => (
              <div
                role="option"
                id={listID + "-" + i}
                key={item.key}
                aria-selected={!!item.selected}
                data-active={i === index}
                onClick={() => select(item)}
              >
                <span>
                  {item.value}
                  {item.detail && item.detail !== item.value && (
                    <small>{item.detail}</small>
                  )}
                </span>
                {item.selected && <Check size={16} aria-hidden />}
              </div>
            ))}
            {!items.length && (
              <div role="status">
                {msg(
                  waiting
                    ? "正在读取"
                    : error
                      ? "选项读取失败，可手动填写"
                      : "没有匹配的选项",
                )}
              </div>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
