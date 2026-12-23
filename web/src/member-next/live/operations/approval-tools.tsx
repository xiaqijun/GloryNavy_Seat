import {
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import Dropdown from "antd/es/dropdown";
import Popover from "antd/es/popover";
import { Check, RotateCcw, Rows3, SlidersHorizontal, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { FormInput } from "@/components/ui/form-fields";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { msg } from "@/lib/i18n";
import { usePhoneControls } from "../../use-phone-controls";
import { useSelectTransition } from "../../use-select-transition";
import "./approval-tools.css";

const densities = [
  { size: 56, label: msg("紧凑") },
  { size: 60, label: msg("标准") },
  { size: 64, label: msg("舒展") },
] as const;

export type ApprovalDensity = (typeof densities)[number]["size"];
type Choice = ComponentProps<typeof SearchableSelect>;
type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  density: ApprovalDensity;
  onDensity: (density: ApprovalDensity) => void;
  kind: Choice;
  corporation: Choice;
  status: Choice;
  applicant: Choice;
  applicantHint: ReactNode;
  mine: ReactNode;
  refresh: ReactNode;
  params: URLSearchParams;
  sort: string;
  defaultSort: string;
  hasSearch: boolean;
  count?: number;
  onChange: (values: Record<string, string>) => void;
  onReset: (clearSearch: boolean) => void;
};

function DensityMenu({
  density,
  onDensity,
}: Pick<Props, "density" | "onDensity">) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const transitionName = useSelectTransition();
  const current = densities.find(({ size }) => size === density)!;
  return (
    <Dropdown
      trigger={["click"]}
      transitionName={transitionName}
      placement="bottomRight"
      autoFocus
      open={open}
      onOpenChange={setOpen}
      classNames={{ root: "op-density-menu" }}
      menu={{
        selectable: true,
        selectedKeys: [String(density)],
        items: densities.map(({ size, label }) => ({
          key: String(size),
          label,
          icon: (
            <Check
              size={14}
              aria-hidden
              style={{ visibility: size === density ? "visible" : "hidden" }}
            />
          ),
          onClick: ({ domEvent }) => {
            // Enter must not also activate the button when focus returns.
            domEvent.preventDefault();
            onDensity(size);
            trigger.current?.focus();
          },
        })),
      }}
    >
      <Button
        type="button"
        ref={trigger}
        variant="outline"
        aria-label={msg("列表密度")}
        aria-haspopup="menu"
        aria-expanded={open}
        title={msg("列表密度") + " · " + current.label}
      >
        <Rows3 size={17} aria-hidden />
      </Button>
    </Dropdown>
  );
}

// On a phone use the preview's chips for short lists. A full corporation
// directory still needs a searchable picker instead of hundreds of chips.
function FilterChoice({ phone, field }: { phone: boolean; field: Choice }) {
  return (
    <div className="op-filter-field" role="group" aria-label={field.label}>
      <span>{field.label}</span>
      {phone && field.options.length <= 16 ? (
        <div className="op-filter-chips">
          {field.options.map(({ value, label }) => (
            <button
              type="button"
              key={value}
              aria-pressed={value === field.value}
              onClick={() => {
                if (value !== field.value) field.onValueChange(value);
              }}
            >
              {value === field.value && <Check size={14} aria-hidden />}
              {label}
            </button>
          ))}
        </div>
      ) : (
        <SearchableSelect {...field} />
      )}
    </div>
  );
}

const periods = [
  { value: "", label: msg("全部时间") },
  { value: "1", label: msg("今天") },
  { value: "3", label: msg("近 {0} 天", 3) },
  { value: "7", label: msg("近 {0} 天", 7) },
  { value: "custom", label: msg("自定义") },
];

const dayMs = 86_400_000;

function adjacentDay(value: string, offset: number) {
  const day = Date.parse(value);
  if (Number.isFinite(day))
    return new Date(day + offset * dayMs).toISOString().slice(0, 10);
}

function DateFilter({
  phone,
  params,
  onChange,
}: Pick<Props, "params" | "onChange"> & { phone: boolean }) {
  // Both endpoints must change together. The server takes UTC days and
  // excludes the upper bound, including for a one-day quick filter.
  const [today] = useState(() => new Date().setUTCHours(0, 0, 0, 0));
  const [editing, setEditing] = useState(false);
  const midnight = (offset: number) =>
    new Date(today + offset * dayMs).toISOString().slice(0, 10) + "T00:00:00Z";
  const from = params.get("from") ?? "";
  const until = params.get("until") ?? "";
  const preset =
    until === midnight(1)
      ? [1, 3, 7].find((n) => from === midnight(1 - n))
      : undefined;
  const value = editing
    ? "custom"
    : preset
      ? String(preset)
      : from || until
        ? "custom"
        : "";
  return (
    <>
      <FilterChoice
        phone={phone}
        field={{
          label: msg("日期"),
          value,
          options: periods,
          onValueChange: (next) => {
            setEditing(next === "custom");
            if (next === "custom") return;
            onChange({
              from: next ? midnight(1 - Number(next)) : "",
              until: next ? midnight(1) : "",
            });
          },
        }}
      />
      {value === "custom" && (
        <div className="op-filter-dates">
          {(["from", "until"] as const).map((key) => (
            <label key={key}>
              {key === "from"
                ? msg("起始日期（UTC）")
                : msg("截止日期（UTC，不含）")}
              <FormInput
                type="date"
                min={key === "until" ? adjacentDay(from, 1) : undefined}
                max={key === "from" ? adjacentDay(until, -1) : undefined}
                value={params.get(key)?.slice(0, 10) ?? ""}
                onChange={(event) => {
                  if (!event.currentTarget.reportValidity()) return;
                  const day = event.currentTarget.value;
                  onChange({ [key]: day ? day + "T00:00:00Z" : "" });
                }}
              />
            </label>
          ))}
        </div>
      )}
    </>
  );
}

export default function ApprovalTools(props: Props) {
  const {
    open,
    onOpenChange,
    params,
    sort,
    defaultSort,
    onChange,
    onReset,
    count,
    kind,
    corporation,
    status,
    applicant,
    applicantHint,
    mine,
    refresh,
  } = props;
  const phone = usePhoneControls();
  const transitionName = useSelectTransition();
  const [resetOnOpen, setResetOnOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [dateKey, resetDate] = useState(0);
  const filtered =
    !!status.value ||
    ["corporation", "account", "from", "until", "mine", "min", "max"].some(
      (key) => params.get(key),
    );
  const changed =
    filtered || !!kind.value || props.hasSearch || sort !== defaultSort;
  // Keep the trigger and the open panel stationary while choices change.
  const toggle = (next: boolean) => {
    if (next) setResetOnOpen(changed);
    onOpenChange(next);
  };
  const close = () => {
    onOpenChange(false);
    trigger.current?.focus();
  };
  const reset = (all: boolean) => {
    resetDate((key) => key + 1);
    onReset(all);
  };
  const filter = (
    <Button
      type="button"
      variant="outline"
      ref={trigger}
      title={msg("更多筛选")}
      aria-label={msg("筛选")}
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-controls={open ? id : undefined}
      data-filtered={filtered || (phone && !!kind.value) || undefined}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) close();
      }}
    >
      <SlidersHorizontal size={17} aria-hidden />
    </Button>
  );
  const content = (
    <>
      <div className="op-filter-body">
        {!phone && refresh}
        {phone && <FilterChoice phone field={kind} />}
        <FilterChoice phone={phone} field={applicant} />
        {applicantHint}
        <DateFilter
          key={dateKey}
          phone={phone}
          params={params}
          onChange={onChange}
        />
        <FilterChoice phone={phone} field={status} />
        <FilterChoice phone={phone} field={corporation} />
        {mine}
        {phone && (
          <FilterChoice
            phone
            field={{
              label: msg("排序方式"),
              value: sort,
              onValueChange: (next) => onChange({ sort: next }),
              options: [
                { value: "time_desc", label: msg("最新优先") },
                { value: "time_asc", label: msg("最早优先") },
                { value: "id_desc", label: msg("编号降序") },
                { value: "id_asc", label: msg("编号升序") },
              ],
            }}
          />
        )}
      </div>
      <div className="op-filter-foot">
        <Button variant="outline" onClick={() => reset(false)}>
          {phone ? msg("重置") : msg("重置筛选")}
        </Button>
        <Button onClick={close}>
          {phone
            ? msg("查看结果") + (count == null ? "" : " · " + count)
            : msg("完成")}
        </Button>
      </div>
    </>
  );
  return (
    <header className="approval-heading">
      {phone ? (
        <Dialog.Root open={open} onOpenChange={toggle}>
          <Dialog.Trigger asChild>{filter}</Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="op-filter-mask" />
            <Dialog.Content
              aria-describedby={undefined}
              className="op-filter-sheet"
              id={id}
              onOpenAutoFocus={(event) => {
                event.preventDefault();
                document.getElementById(id)?.focus({ preventScroll: true });
              }}
            >
              <header>
                <Dialog.Title>{msg("筛选与排序")}</Dialog.Title>
                {refresh}
                <Dialog.Close aria-label={msg("关闭")}>
                  <X size={18} aria-hidden />
                </Dialog.Close>
              </header>
              {content}
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      ) : (
        <Popover
          open={open}
          motion={{ motionName: transitionName }}
          afterOpenChange={(shown) => {
            if (shown && trigger.current === document.activeElement)
              document.getElementById(id)?.focus({ preventScroll: true });
          }}
          onOpenChange={toggle}
          trigger="click"
          placement="bottomRight"
          arrow={false}
          destroyOnHidden
          classNames={{ root: "op-filter-popover" }}
          content={
            <div
              id={id}
              role="dialog"
              tabIndex={-1}
              aria-label={msg("更多筛选")}
              className="op-filter-panel"
              onKeyDown={(event) => {
                if (event.key === "Escape" && !event.defaultPrevented) close();
              }}
            >
              {content}
            </div>
          }
        >
          {filter}
        </Popover>
      )}
      {(open ? resetOnOpen : changed) && (
        <Button
          variant="outline"
          type="button"
          title={msg("全部重置")}
          aria-label={msg("全部重置")}
          onClick={() => reset(true)}
        >
          <RotateCcw size={16} aria-hidden />
        </Button>
      )}
      {!phone && (
        <DensityMenu density={props.density} onDensity={props.onDensity} />
      )}
    </header>
  );
}
