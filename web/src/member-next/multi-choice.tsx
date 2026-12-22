import { FormChoice } from "@/components/ui/form-choice";
import { useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { SearchInput } from "@/components/search-input";
import { Modal } from "@/components/ui/dialog";
import type { MultiChoiceProps } from "@/components/ui/form-context";
import { msg } from "@/lib/i18n";
import { Button } from "./basic-controls";
import { filterOptions } from "./select-options";

// A draft lives only for this opening. Cancelling or losing permission drops it.
// The parent renders the applied items, including any unavailable historical IDs.
export function MultiChoice(props: MultiChoiceProps) {
  const { value, label, placeholder, disabled } = props;
  const [open, setOpen] = useState(false);
  const description = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  if (open && disabled) setOpen(false);
  return (
    <>
      <button
        type="button"
        ref={trigger}
        className="ui-select-trigger mn-select mn-multi-trigger"
        aria-haspopup="dialog"
        aria-label={label}
        aria-describedby={description}
        aria-expanded={open && !disabled}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <span id={description}>
          {value.length ? msg("已选 {0} 项", value.length) : placeholder}
        </span>
        <ChevronDown size={16} aria-hidden />
      </button>
      {open && !disabled && (
        <ChoiceDialog
          {...props}
          key={JSON.stringify(value)}
          close={() => setOpen(false)}
          trigger={trigger}
        />
      )}
    </>
  );
}

function ChoiceDialog({
  label,
  options,
  value,
  onValueChange,
  limit,
  limitMessage,
  trigger,
  close,
}: MultiChoiceProps & {
  trigger: React.RefObject<HTMLButtonElement | null>;
  close: () => void;
}) {
  const [draft, setDraft] = useState(() => new Set(value));
  const [search, setSearch] = useState("");
  const shown = filterOptions(options, search);
  // Don't add a newly unavailable item or silently revoke an existing grant.
  const available = new Set(options.map((option) => option.value));
  const original = new Set(value);
  const next = [...draft].filter((id) => original.has(id) || available.has(id));
  const atLimit = next.length >= limit;
  return (
    <Modal
      title={label}
      size="compact"
      close={close}
      className="mn-multi-dialog"
      returnFocusRef={trigger}
      footer={
        <>
          <Button type="button" variant="outline" onClick={close}>
            {msg("取消")}
          </Button>
          <Button
            type="button"
            disabled={next.length > limit || next.length !== draft.size}
            onClick={() => {
              onValueChange(next);
              close();
            }}
          >
            {msg("应用")}
          </Button>
        </>
      }
    >
      <div className="mn-multi-content">
        <SearchInput
          aria-label={msg("搜索")}
          placeholder={msg("搜索")}
          inputMode="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onClear={() => setSearch("")}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
        />
        <div className="mn-multi-summary">
          <span role="status">
            {msg("已选 {0} 项", draft.size)}
            {atLimit && <> · {limitMessage}</>}
          </span>
          <Button
            type="button"
            variant="ghost"
            disabled={!draft.size}
            onClick={() => setDraft(new Set())}
          >
            {msg("清空选择")}
          </Button>
        </div>
        <div
          role="group"
          aria-label={label}
          className="mn-multi-list"
          key={search}
        >
          {shown.map(({ value: id, label: text }) => (
            <FormChoice
              key={id}
              type="checkbox"
              value={id}
              checked={draft.has(id)}
              disabled={atLimit && !draft.has(id)}
              onChange={(isChecked) => {
                setDraft((current) => {
                  if (isChecked && current.size >= limit) return current;
                  const changed = new Set(current);
                  if (isChecked) changed.add(id);
                  else changed.delete(id);
                  return changed;
                });
              }}
            >
              <span>{text}</span>
            </FormChoice>
          ))}
          {!shown.length && <p role="status">{msg("没有匹配的选项")}</p>}
        </div>
      </div>
    </Modal>
  );
}
