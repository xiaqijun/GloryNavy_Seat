import type { ReactNode } from "react";
import {
  ChevronRight,
  Gift,
  Landmark,
  Layers3,
  Package,
  Ship,
} from "lucide-react";
import { EveImage } from "@/components/eve-image";
import { formatCompactISK } from "@/modules/loan/amount-format";
import { getLocale, msg } from "@/lib/i18n";
import type { Order } from "@/modules/exchange/rewards-api";
import type { Case } from "@/modules/welfare/api";
import type { QueueItem } from "./api";

function RequestMark({ item }: { item?: QueueItem }) {
  const detail =
    item?.source === "welfare"
      ? (item.payload as Partial<Case>).detail
      : undefined;
  const ship =
    detail?.ship_type_id || detail?.rewards?.fittings?.[0]?.ship_type_id;
  const product =
    item?.source === "exchange"
      ? (item.payload as Partial<Order>).type_id
      : undefined;
  if (ship && ship !== "0")
    return (
      <EveImage
        className="op-request-mark"
        kind="type"
        id={ship}
        variation="render"
      />
    );
  if (product && product !== "0")
    return <EveImage className="op-request-mark" kind="type" id={product} />;
  const [Icon, tone]: [typeof Ship, string] = !item
    ? [Layers3, "blue"]
    : item.source === "loan"
      ? [Landmark, "mint"]
      : item.source === "exchange"
        ? [Package, "gold"]
        : ["srp", "solo", "supercarrier", "titan"].includes(item.kind)
          ? [Ship, "blue"]
          : [Gift, "iris"];
  return (
    <span className="op-request-mark" data-tone={tone} aria-hidden="true">
      <Icon size={17} />
    </span>
  );
}

export function RequestTitle({
  item,
  type,
  id,
  subject,
  open,
}: {
  item?: QueueItem;
  type: string;
  id: string;
  subject: string;
  open: () => void;
}) {
  const prefix = type + " · ";
  const detail =
    subject === type
      ? ""
      : subject.startsWith(prefix)
        ? subject.slice(prefix.length)
        : subject;
  const label = [type, "#" + id, detail].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      className="op-record-title"
      data-grid-action="open"
      onClick={open}
      title={label}
      aria-label={label}
    >
      <RequestMark item={item} />
      <strong>{type}</strong>
      <span className="op-request-id">#{id}</span>
      {detail && <span className="op-request-description">{detail}</span>}
    </button>
  );
}

// Preserve the full, unrounded summary even when space only permits the first reward.
export function RequestValue({
  parts,
  estimate,
  cash,
}: {
  parts: string[];
  estimate?: string;
  cash: number;
}) {
  const [first, ...rest] = parts.filter(Boolean);
  const label = [estimate, first, ...rest].filter(Boolean).join(" · ");
  return (
    <div
      className="approval-value op-request-value"
      title={label}
      role="group"
      aria-label={label}
    >
      {estimate && <span className="op-estimate">{estimate}</span>}
      <strong>{first || "—"}</strong>
      {cash >= 100_000_000 && (
        <span className="op-compact-value">
          {formatCompactISK(cash, getLocale())}
        </span>
      )}
      {rest.length > 0 && (
        <>
          <span className="op-value-extra"> · {rest.join(" · ")}</span>
          <span className="op-extra-count" aria-hidden="true">
            +{rest.length}
          </span>
        </>
      )}
    </div>
  );
}

export function RequestStatus({
  label,
  extra,
  tone,
}: {
  label: string;
  extra?: string;
  tone: "mint" | "rose" | "gold" | "blue" | "plain";
}) {
  const detail = extra && extra !== label ? extra : "";
  return (
    <div
      className="op-request-status"
      title={detail ? label + " · " + detail : label}
    >
      <span className="mn-status approval-status" data-tone={tone}>
        <span>{label}</span>
      </span>
      {detail && <span>{detail}</span>}
    </div>
  );
}

export function RequestTime({ value }: { value: string }) {
  const time = new Date(value);
  const now = new Date();
  const today = time.toDateString() === now.toDateString();
  now.setDate(now.getDate() - 1);
  const day = today
    ? msg("今天")
    : time.toDateString() === now.toDateString()
      ? msg("昨天")
      : time.toLocaleDateString(getLocale(), {
          month: "2-digit",
          day: "2-digit",
        });
  return (
    <time dateTime={value} title={time.toLocaleString(getLocale())}>
      {day}{" "}
      {time.toLocaleTimeString(getLocale(), {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })}
    </time>
  );
}

export function RequestAction({
  label,
  open,
  preload,
  children,
}: {
  label: string;
  open: () => void;
  preload?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="op-request-action"
      aria-label={label}
      data-grid-action="more"
      onPointerEnter={preload}
      onFocus={preload}
      onClick={open}
    >
      {children}
      <ChevronRight size={14} aria-hidden="true" />
    </button>
  );
}
