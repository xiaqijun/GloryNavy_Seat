import { FormTextArea } from "@/components/ui/form-fields";
import { RecordGrid, type GridColumn } from "@/components/ui/record-grid";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Scale,
  Settings2,
  FileText,
  MapPin,
  Truck,
  Copy,
} from "lucide-react";
import { msg, getLocale } from "@/lib/i18n";
import { EveImage } from "@/components/eve-image";
import { useToast } from "@/components/ui/toast-context";
import { IconAction } from "@/components/ui/icon-action";
import { ContractPicker } from "@/modules/market/contract-picker";
import { RatioEditor } from "@/modules/market/page";
import * as market from "@/modules/market/api";
import { Button, StateBlock } from "../../ui";
import { Failure, Loading } from "../shared";
import { appraisalListError, courierListError, pasteItemList } from "./item-list-limits";
import { itemText, transferable } from "./rules";
import "./services.css";
export type Valuation = {
  draft: string;
  result?: market.Appraisal;
  source?: string;
};
const prices = [
  ["buy", msg("收购价"), ArrowDownLeft],
  ["mid", msg("中间价"), Scale],
  ["sell", msg("出售价"), ArrowUpRight],
] as const;
const problems: Record<string, string> = {
  invalid_quantity: msg("数量格式无效"),
  unknown_type: msg("未识别物品"),
  unavailable: msg("报价暂不可用，可重试"),
  missing_orders: msg("缺少买单或卖单"),
};
const amount = (v: string | null) =>
  v === null ? "—" : v.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
type Line = market.Appraisal["lines"][number];
const item = (l: Line) => (
  <div className="sv-item">
    {l.type_id !== "0" && <EveImage kind="type" id={l.type_id} />}
    <div>
      {l.name || l.input}
      {l.status !== "ready" && (
        <small className="sv-warning">{problems[l.status]}</small>
      )}
    </div>
  </div>
);
const quantity = (l: Line) =>
  "× " +
  (l.quantity === "0" ? "—" : BigInt(l.quantity).toLocaleString(getLocale()));
const priceColumns: GridColumn<Line>[] = [
  { id: "item", label: msg("物品"), cell: item },
  { id: "quantity", label: msg("数量"), align: "right", cell: quantity },
  ...prices.map(([key, label]) => ({
    id: key,
    label: label + " / ISK",
    align: "right" as const,
    cell: (l: Line) => amount(l[key]),
  })),
];

export default function Appraisal({
  user,
  csrf,
  value,
  update,
  ship,
  contracts,
}: {
  user: string;
  csrf: string;
  value: Valuation;
  update: (v: Valuation) => void;
  ship?: (text: string) => void;
  contracts: boolean;
}) {
  const { draft, result, source } = value;
  const [picker, choose] = useState(false),
    [editor, edit] = useState(false),
    [copyError, showError] = useState(false);
  const toast = useToast();
  const q = useQuery({
    queryKey: ["market", "settings", user],
    queryFn: ({ signal }) => market.context(signal),
    retry: false,
  });
  const estimate = useMutation({
    mutationFn: (text: string) => market.estimate(csrf, text),
  });
  const reset = (text: string) => {
    estimate.reset();
    update({ draft: text });
    showError(false);
  };
  const busy = estimate.isPending;
  const listError = source ? "" : appraisalListError(draft);
  const valid = !!draft.trim() && !listError;
  if (q.isPending) return <Loading />;
  if (q.isError) return <Failure error={q.error} retry={q.refetch} />;
  const ratio = result?.ratio_bps ?? q.data.settings.ratio_bps;
  const goods = result ? itemText(result) : "";
  const complete = result && transferable(result) && !busy;
  const shippingError = ship && complete ? courierListError(goods) : "";
  const times =
    result?.lines.flatMap((l) =>
      l.observed_at ? [Date.parse(l.observed_at)] : [],
    ) || [];
  async function copy() {
    if (!complete) return;
    const report = [
      source,
      ...prices.map(
        ([key, label]) =>
          label +
          " " +
          amount(result.totals[key]) +
          " ISK" +
          (ratio === 10000
            ? ""
            : " · " +
              msg("折算") +
              " " +
              amount(result.adjusted[key]) +
              " ISK"),
      ),
      goods,
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(report);
      showError(false);
      toast.success(msg("已复制"));
    } catch {
      showError(true);
    }
  }
  return (
    <section className="sv-root sv-appraisal">
      <div className="sv-columns">
        <form
          className="mn-card sv-panel"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid || busy || source) return;
            showError(false);
            update({ draft });
            // A late response from an unmounted form must not replace a newer draft.
            estimate.mutate(draft, {
              onSuccess: (result, text) => update({ draft: text, result }),
            });
          }}
        >
          <header className="sv-bar">
            <h2>
              <label htmlFor="sv-items">
                {source ? msg("合同物品") : msg("物品清单")}
              </label>
            </h2>
            {contracts && (
              <Button
                variant="outline"
                type="button"
                disabled={busy}
                onClick={() => choose(true)}
              >
                <FileText size={16} />
                {msg("从合同估价")}
              </Button>
            )}
          </header>
          {source && <strong>{source}</strong>}
          <FormTextArea
            id="sv-items"
            disabled={busy}
            readOnly={!!source}
            value={source ? goods : draft}
            onChange={(e) => reset(e.target.value)}
            onPaste={(e) => pasteItemList(e, reset)}
            rows={6}
            aria-invalid={!!listError}
            aria-describedby={source ? undefined : "sv-items-hint"}
            placeholder={msg(
              "粘贴游戏中的物品清单，或逐行输入：\n三钛合金 × 1000\nDamage Control II × 1",
            )}
          />
          <div className="sv-bar">
            {source ? (
              <Button
                variant="outline"
                type="button"
                onClick={() => reset(draft)}
              >
                {msg("返回粘贴清单")}
              </Button>
            ) : (
              <>
                <span
                  id="sv-items-hint"
                  className="sv-hint"
                  role={listError ? "alert" : undefined}
                >
                  {listError || msg("最多 100 行 · 数量默认为 1")}
                </span>
                <Button disabled={!valid || busy} type="submit">
                  {busy ? msg("正在估价…") : msg("估价")}
                </Button>
              </>
            )}
          </div>
          {estimate.isError && <p role="alert">{estimate.error.message}</p>}
        </form>
        <section className="mn-card sv-panel" aria-busy={busy}>
          <header className="sv-bar">
            <h2>
              <MapPin size={17} aria-hidden />
              {msg("吉他 4-4")} <small>ISK</small>
            </h2>
            <div className="sv-tools">
              {msg("折算比例")} {ratio / 100}%
              {q.data.administrator && (
                <IconAction
                  label={msg("估价比例")}
                  disabled={busy}
                  onClick={() => edit(true)}
                >
                  <Settings2 />
                </IconAction>
              )}
            </div>
          </header>
          {busy ? (
            <Loading />
          ) : result?.lines.length ? (
            <>
              <dl className="sv-prices">
                {prices.map(([key, label, Icon]) => (
                  <div key={key}>
                    <dt>
                      <Icon size={17} />
                      {label}
                    </dt>
                    <dd>{amount(result.totals[key])} ISK</dd>
                    {ratio !== 10000 && (
                      <dd>
                        {msg("折算")} {amount(result.adjusted[key])} ISK
                      </dd>
                    )}
                  </div>
                ))}
              </dl>
              {!complete ? (
                <p role="status" className="sv-warning">
                  {msg("部分物品报价不完整，以下为已知小计。")}
                </p>
              ) : null}
              <div className="sv-tools">
                {times.length > 0 && (
                  <small>
                    {msg("行情")} ·{" "}
                    {new Date(Math.min(...times)).toLocaleString(getLocale(), {
                      hour12: false,
                    })}
                  </small>
                )}
                <Button
                  variant="outline"
                  disabled={!complete}
                  onClick={() => void copy()}
                >
                  <Copy size={16} />
                  {msg("复制报价")}
                </Button>
                {ship && (
                  <Button
                    disabled={!complete || !!shippingError}
                    onClick={() => ship(goods)}
                  >
                    <Truck size={16} />
                    {msg("带入快递")}
                  </Button>
                )}
              </div>
              {shippingError && <p role="alert">{shippingError}</p>}
              {copyError && <p role="alert">{msg("复制失败，请手动复制")}</p>}
            </>
          ) : (
            <StateBlock
              state="empty"
              title={result ? msg("没有可估价的物品") : msg("请先完成物品估价")}
            />
          )}
        </section>
      </div>
      <section className="mn-table sv-price-table">
        <header className="sv-bar">
          <h2>
            {msg("物品明细")} <small>{result?.lines.length ?? 0}</small>
          </h2>
          <span className="sv-hint">{source || msg("物品清单")} · ISK</span>
        </header>
        {result?.lines.length ? (
          <RecordGrid
            label={msg("物品估价")}
            rows={result.lines.map((line, index) => ({ ...line, index }))}
            rowKey={(row) => row.index}
            columns={priceColumns}
            minWidth={720}
            mobileRow={(l) => (
              <div className="sv-price-entry">
                {item(l)}
                <span>{quantity(l)}</span>
                {prices.map(([key, label]) => (
                  <span key={key}>
                    <small>{label}</small>
                    {amount(l[key])}
                  </span>
                ))}
              </div>
            )}
          />
        ) : (
          <StateBlock
            state="empty"
            title={result ? msg("没有可估价的物品") : msg("暂无物品明细")}
          />
        )}
      </section>
      {picker && (
        <ContractPicker
          user={user}
          csrf={csrf}
          close={() => choose(false)}
          done={(result, source) => {
            estimate.reset();
            showError(false);
            update({ draft, result, source });
            choose(false);
          }}
        />
      )}
      {editor && q.data.administrator && (
        <RatioEditor
          value={q.data.settings}
          csrf={csrf}
          close={() => edit(false)}
          done={() => {
            edit(false);
            reset(draft);
            void q.refetch();
          }}
        />
      )}
    </section>
  );
}
