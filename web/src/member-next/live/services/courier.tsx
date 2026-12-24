import { FormInput, FormTextArea } from "@/components/ui/form-fields";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { ArrowRight, Copy, Check, ExternalLink, FileText } from "lucide-react";
import { msg, getLocale } from "@/lib/i18n";
import { IconAction } from "@/components/ui/icon-action";
import { useToast } from "@/components/ui/toast-context";
import * as api from "@/modules/courier/api";
import { ContractPicker } from "@/modules/market/contract-picker";
import "@/modules/market/market.css";
import { Button, StateBlock, Select } from "../../ui";
import { Refresh, Loading, Failure } from "../shared";
import { courierListError, pasteItemList } from "./item-list-limits";
import { itemText, transferable, routeOptions } from "./rules";
import "./services.css";
const format = (n: number) =>
  n.toLocaleString(getLocale(), { maximumFractionDigits: 2 });
const isk = (n: number) =>
  (n < 1e6
    ? format(n)
    : new Intl.NumberFormat("en-US", {
        notation: "compact",
        maximumFractionDigits: 2,
      }).format(n)) + " ISK";
export default function Courier({
  user,
  csrf,
  text,
  update,
  contracts,
}: {
  user: string;
  csrf: string;
  text: string;
  update: (t: string) => void;
  contracts: boolean;
}) {
  const toast = useToast();
  const [origin, from] = useState(""),
    [routeID, to] = useState("");
  const [manual, toggle] = useState(false),
    [picker, choose] = useState(false),
    [source, setSource] = useState("");
  const [volume, setVolume] = useState("0"),
    [collateral, setCollateral] = useState("0");
  const [copied, mark] = useState(""),
    [problem, warn] = useState("");
  const q = useQuery({
    queryKey: ["courier", "routes", user],
    queryFn: ({ signal }) => api.routes(signal),
    refetchInterval: 300000,
    retry: false,
  });
  const estimate = useMutation({
    mutationFn: (v: string) => api.appraise(csrf, v.trim()),
  });
  const { origins, destinations, options } = routeOptions(
    q.isSuccess ? q.data : undefined,
    origin,
  );
  const route = destinations.find((r) => String(r.id) === routeID);
  const app =
    !manual && estimate.isSuccess && estimate.variables === text
      ? estimate.data.appraisal
      : undefined;
  const failed = Object.entries(app?.failed_items ?? {});
  const size = api.inputNumber(volume) + (app?.volume ?? 0);
  const price = api.inputNumber(collateral) + (app?.sell_price ?? 0);
  const valid = [size, price].every(
    (n) => Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER,
  );
  const priced = manual || (!!app && !failed.length);
  const result =
    route && priced && valid && size > 0 ? api.quote(route, size, price) : null;
  const ready =
    !!result &&
    !result.oversized &&
    q.isSuccess &&
    !q.isFetching &&
    !estimate.isPending;
  const reset = () => {
    mark("");
    warn("");
  };
  function changeCargo(value: string) {
    update(value);
    setSource("");
    estimate.reset();
    reset();
  }
  function changeMode(next: boolean) {
    if (manual === next) return;
    toggle(next);
    setVolume("0");
    setCollateral("0");
    reset();
  }
  async function copy(label: string, value: string) {
    if (!ready) return;
    try {
      await navigator.clipboard.writeText(value);
      mark(label + value);
      warn("");
      toast.success(msg("已复制"));
    } catch {
      warn(msg("复制失败，请手动复制"));
    }
  }
  const fields =
    route && result
      ? [
          [msg("合同发给"), "Heavy Assets Logistics"],
          [msg("运送至"), route.end],
          [msg("报酬 / ISK"), String(Math.round(result.reward))],
          [msg("合同押金 / ISK"), String(Math.round(result.collateral))],
        ]
      : [];
  const terms = route
    ? [
        [msg("到期天数"), String(route.expiration)],
        [msg("完成天数"), String(route.completion)],
      ]
    : [];
  const info = [
    ...fields,
    [msg("起点"), origin],
    ...terms,
    [msg("总计体积"), size + " m³"],
  ]
    .map((pair) => pair.join(": "))
    .join("\n");
  const busy = estimate.isPending;
  const listError = manual ? "" : courierListError(text);
  return (
    <div className="sv-root sv-courier">
      <section className="mn-card sv-panel sv-itinerary">
        <div className="sv-route">
          <div>
            <span>{msg("起点")}</span>
            <Select
              label={msg("起点")}
              placeholder={msg("起点")}
              value={origins.some((o) => o.value === origin) ? origin : ""}
              disabled={!origins.length}
              options={origins}
              onValueChange={(v) => {
                from(v);
                const available = routeOptions(q.data, v).destinations;
                to(available.length === 1 ? String(available[0].id) : "");
                reset();
              }}
            />
          </div>
          <ArrowRight size={17} aria-hidden />
          <div>
            <span>{msg("终点")}</span>
            <Select
              label={msg("终点")}
              placeholder={msg("终点")}
              value={route ? routeID : ""}
              options={options}
              disabled={!options.length}
              onValueChange={(v) => {
                to(v);
                reset();
              }}
            />
          </div>
        </div>
        {q.isPending ? (
          <Loading />
        ) : q.isError ? (
          <Failure error={q.error} retry={q.refetch} />
        ) : !origins.length ? (
          <p role="status">{msg("暂无可用路线")}</p>
        ) : route ? (
          <dl className="sv-rates">
            {[
              [msg("体积单价"), format(route.cost_per_m3) + " ISK/m³"],
              [msg("押金费率"), format(route.collateral_percentage) + "%"],
              [msg("最低运费"), isk(route.minimum_cost)],
              [
                msg("运量上限"),
                route.transport_volume
                  ? format(route.transport_volume) + " m³"
                  : msg("不限"),
              ],
            ].map(([label, v]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        ) : routeID ? (
          <p role="alert">{msg("当前筛选已不可用")}</p>
        ) : null}
        <div className="sv-tools">
          <a
            className="mn-link"
            href="https://hallogistics.space/"
            target="_blank"
            rel="noreferrer"
          >
            HA Logistics <ExternalLink size={15} />
          </a>
          <Refresh
            pending={q.isFetching}
            onClick={() => {
              reset();
              void q.refetch();
            }}
          />
        </div>
      </section>
      <div className="sv-columns">
        <section className="mn-card sv-panel">
          <div className="sv-bar">
            <div
              className="sv-tabs"
              role="group"
              aria-label={msg("货物输入方式")}
            >
              {[false, true].map((v) => (
                <Button
                  key={String(v)}
                  variant="ghost"
                  aria-pressed={v === manual}
                  disabled={busy}
                  onClick={() => changeMode(v)}
                >
                  {v ? msg("手动填写") : msg("物品清单")}
                </Button>
              ))}
            </div>
            {contracts && !manual && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => choose(true)}
              >
                <FileText size={16} />
                {msg("从合同估价")}
              </Button>
            )}
          </div>
          {!manual && (
            <>
              {source && <b>{source}</b>}
              <FormTextArea
                aria-label={msg("物品清单")}
                rows={7}
                value={text}
                disabled={busy}
                aria-invalid={!!listError}
                aria-describedby={listError ? "sv-courier-list-error" : undefined}
                placeholder={msg("粘贴物品名称和数量")}
                onChange={(e) => changeCargo(e.target.value)}
                onPaste={(e) => pasteItemList(e, changeCargo)}
              />
              {listError && (
                <p id="sv-courier-list-error" role="alert">
                  {listError}
                </p>
              )}
              <div className="sv-bar">
                <Button
                  disabled={!text.trim() || !!listError || busy}
                  onClick={() => {
                    reset();
                    estimate.mutate(text);
                  }}
                >
                  {busy ? msg("正在估价…") : msg("估价")}
                </Button>
                {app && (
                  <span>
                    {format(app.volume)} m³ · {isk(app.sell_price)}
                  </span>
                )}
                {app?.janice_url && (
                  <a
                    className="mn-link"
                    href={app.janice_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {msg("估价详情")} <ExternalLink size={16} />
                  </a>
                )}
              </div>
              {estimate.isError && <p role="alert">{estimate.error.message}</p>}
              {!!failed.length && (
                <div role="alert">
                  {msg("存在未识别物品，请修正后重新估价")}
                  <ul>
                    {failed.map(([name, count]) => (
                      <li key={name}>
                        {name} × {format(count)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
          <div className="sv-fields">
            <label>
              {manual ? msg("货物体积 / m³") : msg("额外体积 / m³")}
              <FormInput
                inputMode="decimal"
                value={volume}
                onChange={(e) => {
                  setVolume(e.target.value);
                  reset();
                }}
              />
            </label>
            <label>
              {manual ? msg("押金 / ISK") : msg("额外押金 / ISK")}
              <FormInput
                inputMode="decimal"
                value={collateral}
                onChange={(e) => {
                  setCollateral(e.target.value);
                  reset();
                }}
              />
            </label>
          </div>
          {!valid && <p role="alert">{msg("请输入有效的非负数字")}</p>}
          {problem && <p role="alert">{problem}</p>}
        </section>
        <section
          className="mn-card sv-panel sv-receipt"
          aria-label={msg("快递合同")}
        >
          <header className="sv-bar">
            <h2>{msg("快递合同")}</h2>
            {route && (
              <span className="sv-tools sv-hint">
                {origin} <ArrowRight size={15} aria-hidden /> {route.end}
              </span>
            )}
          </header>
          {route && (!result || result.oversized) && (
            <dl className="sv-rates">
              {terms.map(([label, n]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{msg("{0} 天", n)}</dd>
                </div>
              ))}
            </dl>
          )}
          {!route ? (
            <StateBlock state="empty" title={msg("请选择路线")} />
          ) : busy ? (
            <Loading />
          ) : !result ? (
            <StateBlock
              state="empty"
              title={
                !priced ? msg("请先完成物品估价") : msg("请检查货物体积与押金")
              }
            />
          ) : (
            <>
              <dl className="sv-rates sv-quote">
                <div>
                  <dt>{msg("运费")}</dt>
                  <dd title={format(result.reward) + " ISK"}>
                    {isk(result.reward)}
                  </dd>
                </div>
                <div>
                  <dt>{msg("合同押金 / ISK")}</dt>
                  <dd title={format(price) + " ISK"}>{isk(price)}</dd>
                </div>
                <div>
                  <dt>{msg("总计体积")}</dt>
                  <dd>{format(size)} m³</dd>
                </div>
              </dl>
              <div className="sv-bar sv-hint">
                <span>
                  {msg("体积运费")} {isk(result.volumeCost)}
                </span>
                <span>
                  {msg("押金费用")} {isk(result.collateralCost)}
                </span>
                {result.minimumApplied && (
                  <span>{msg("已按最低运费计算")}</span>
                )}
                {!!route.transport_volume && (
                  <span className="sv-capacity">
                    <progress
                      aria-label={msg("运量上限")}
                      value={Math.min(size, route.transport_volume)}
                      max={route.transport_volume}
                    />
                    {format((100 * size) / route.transport_volume)}%
                  </span>
                )}
              </div>
              {result.oversized ? (
                <p role="alert">{msg("体积超出路线运量，请拆分合同")}</p>
              ) : (
                <>
                  <div className="sv-contract-fields">
                    {[...fields, ...terms].map(([label, v]) => (
                      <div key={label} className="sv-copy">
                        <label>
                          {label}
                          <FormInput
                            readOnly
                            value={v}
                            onFocus={(e) => e.target.select()}
                          />
                        </label>
                        <IconAction
                          label={msg("复制 {0}", label)}
                          disabled={!ready}
                          onClick={() => void copy(label, v)}
                        >
                          {copied === label + v ? <Check /> : <Copy />}
                        </IconAction>
                      </div>
                    ))}
                  </div>
                  <Button
                    disabled={!ready}
                    onClick={() => void copy(msg("合同信息"), info)}
                  >
                    <Copy size={16} />
                    {msg("复制合同信息")}
                  </Button>
                </>
              )}
            </>
          )}
        </section>
      </div>
      {picker && (
        <ContractPicker
          user={user}
          csrf={csrf}
          close={() => choose(false)}
          done={(v, label) => {
            choose(false);
            reset();
            const list = itemText(v);
            const error = courierListError(list);
            if (!transferable(v) || error) {
              warn(error || msg("合同报价不完整，未替换货物清单"));
              return;
            }
            setSource(label);
            update(list);
            estimate.mutate(list);
          }}
        />
      )}
    </div>
  );
}
