import { Distribution } from "../distribution";
import { Fragment, useId, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ListFilter } from "lucide-react";
import { EveImage } from "@/components/eve-image";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { getLocale, msg } from "@/lib/i18n";
import * as api from "@/modules/lp/api";
import { PageControls } from "../../page-controls";
import { gridKeyDown } from "../../grid-focus";
import {
  SearchBox,
  Select,
  TextField,
  Status,
  StateBlock,
  Button,
  Facts,
} from "../../ui";
import { Failure, Refresh, Loading } from "../shared";
import { lpRows } from "./rules";
import "./loyalty.css";

const markets = [
  ["10000002", msg("吉他")],
  ["10000043", msg("艾玛")],
  ["10000032", msg("多迪谢")],
  ["10000030", msg("伦斯")],
  ["10000042", msg("赫克")],
];
const num = (n: number) =>
  n.toLocaleString(getLocale(), { maximumFractionDigits: 2 });
const nameOf = (n?: api.Name) =>
  n ? (getLocale() === "en" ? n.en || n.zh : n.zh || n.en) : "";
const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2,
});
function Amount({ value }: { value: number | null }) {
  return value === null ? (
    <>—</>
  ) : (
    <span title={num(value) + " ISK"}>
      {Math.abs(value) >= 1e6 ? compact.format(value) : num(value)} ISK
    </span>
  );
}
type Row = ReturnType<typeof lpRows>[number];
export default function Loyalty({ user }: { user: string }) {
  const [filterOpen, setFilterOpen] = useState(false);
  const id = useId();
  const [faction, setFaction] = useState(""),
    [picked, setPicked] = useState("1000130"),
    [region, setRegion] = useState(markets[0][0]),
    [mode, setMode] = useState<"buy" | "sell">("sell");
  const [tax, setTax] = useState("0"),
    [search, setSearch] = useState(""),
    [sort, setSort] = useState("efficiency"),
    [page, setPage] = useState(1),
    [detail, setDetail] = useState<number>();
  const reset = () => {
    setPage(1);
    setDetail(undefined);
  };
  const catalog = useQuery({
    queryKey: ["lp", user, "catalog"],
    queryFn: ({ signal }) => api.catalog(signal),
    retry: 1,
    staleTime: 300000,
  });
  const corps = (catalog.isSuccess ? catalog.data.corporations : []).filter(
    (c) => !faction || String(c.faction_id) === faction,
  );
  const active = corps.find((c) => String(c.id) === picked) ?? corps[0];
  const corp = active ? String(active.id) : "";
  const offers = useQuery({
    queryKey: ["lp", user, "offers", corp, catalog.data?.build],
    queryFn: async ({ signal }) => {
      const data = await api.offers(corp, signal);
      if (String(data.corporation_id) !== corp)
        throw new Error(msg("服务响应格式异常"));
      return data;
    },
    enabled: !!corp,
    staleTime: 300000,
    retry: 1,
  });
  const shop = offers.isSuccess ? offers.data : undefined;
  const prices = useQuery({
    queryKey: ["lp", user, "prices", corp, region, offers.dataUpdatedAt],
    queryFn: ({ signal }) => api.prices(region, shop!.offers, signal),
    enabled: !!shop?.offers.length && !offers.isFetching,
    retry: 1,
    staleTime: 60000,
  });
  const quote =
    prices.isSuccess && !prices.isFetching && !offers.isFetching
      ? prices.data
      : undefined;
  const rate = tax.trim() ? Number(tax) : NaN;
  const invalid = !Number.isFinite(rate) || rate < 0 || rate > 100;
  const pending = catalog.isFetching || offers.isFetching || prices.isFetching;
  const failed = [catalog, offers, prices].find((x) => x.isError);
  const refresh = () => {
    if (failed) void failed.refetch();
    else if (!corp) void catalog.refetch();
    else void offers.refetch();
  };
  const rows = useMemo(
    () =>
      shop
        ? lpRows(
            shop.offers,
            shop.names,
            quote?.items ?? {},
            mode,
            rate,
            search,
            sort,
            getLocale(),
          )
        : [],
    [shop, quote, mode, rate, search, sort],
  );

  const name = (id: number) => nameOf(shop?.names[id]) || "#" + id;
  const size = 25,
    current = Math.min(page, Math.max(1, Math.ceil(rows.length / size)));
  const pageRows = rows.slice((current - 1) * size, current * size);
  const selected = pageRows.find((r) => r.offer.offer_id === detail);
  const pages = Math.ceil(rows.length / size);
  const turn = (next: number) => {
    setPage(next);
    setDetail(undefined);
  };
  const points = (r: Row) =>
    [
      r.offer.lp_cost && num(r.offer.lp_cost) + " LP",
      r.offer.ak_cost && num(r.offer.ak_cost) + " AK",
    ]
      .filter(Boolean)
      .join(" + ") || "—";
  const efficiency = (r: Row) =>
    r.efficiency === null ? "—" : num(r.efficiency) + " ISK/" + r.point;
  const gain = (r: Row) =>
    r.profit === null && quote && !invalid ? (
      <Status tone="gold">{msg("报价不完整")}</Status>
    ) : (
      <strong
        className={
          r.profit === null ? "" : r.profit < 0 ? "ms-loss" : "ms-gain"
        }
      >
        <Amount value={r.profit} />
      </strong>
    );
  const item = (r: Row) => (
    <button
      type="button"
      className="ms-item"
      data-grid-action="open"
      aria-expanded={selected === r}
      aria-controls={selected === r ? id + "-materials" : undefined}
      onClick={() => setDetail(selected === r ? undefined : r.offer.offer_id)}
    >
      <EveImage
        id={String(r.offer.type_id)}
        kind="type"
        className="ms-product"
      />
      <span>
        <b>{name(r.offer.type_id)}</b>
        <small>
          {r.offer.blueprint
            ? msg("{0} 流程", r.offer.quantity)
            : "× " + num(r.offer.quantity)}{" "}
          · {msg("材料明细")}
        </small>
      </span>
      <ChevronDown aria-hidden size={15} />
    </button>
  );
  const details = selected && (
    <div className="ms-lp-breakdown" id={id + "-materials"}>
      <div>
        <Facts
          items={[
            [
              msg("产出"),
              name(selected.product.type_id) +
                " × " +
                num(selected.product.quantity),
            ],
            [
              msg("商店 ISK"),
              <Amount key="store" value={selected.offer.isk_cost} />,
            ],
          ]}
        />
      </div>
      <div>
        <h3>{msg("材料明细")}</h3>
        {!selected.materials.length && <p>{msg("无需材料")}</p>}
        {selected.materials.map((m, i) => (
          <div key={i}>
            {i === selected.offer.required_items.length && (
              <h3>{msg("制造材料（ME 0）")}</h3>
            )}
            <div className="ms-material">
              <EveImage
                id={String(m.type_id)}
                kind="type"
                className="ms-product"
              />
              <span>
                {name(m.type_id)} × {num(m.quantity)}
              </span>
              <Amount
                value={
                  quote?.items[m.type_id]?.sell
                    ? quote.items[m.type_id].sell! * m.quantity
                    : null
                }
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
  const waiting = msg(
    offers.isFetching ? "正在读取 LP 商店…" : "正在查询市场价格…",
  );
  const labels = [
    msg("兑换物品"),
    msg("点数"),
    msg("ISK 与材料成本"),
    msg("产出估值"),
    msg("预计收益"),
    msg("单位点数收益"),
  ];
  return (
    <div className="ms-lp">
      <div className="mn-card ms-lp-list">
        <div className="ms-lp-filter">
          <b>
            {nameOf(active) || msg("NPC 军团")} ·{" "}
            {markets.find(([key]) => key === region)?.[1]}
          </b>
          <Button
            variant="outline"
            aria-expanded={filterOpen}
            aria-controls={id + "-filters"}
            onClick={() => setFilterOpen(!filterOpen)}
          >
            <ListFilter size={16} aria-hidden /> {msg("筛选")}
          </Button>
        </div>
        <section
          className="ms-pricing"
          id={id + "-filters"}
          data-open={filterOpen}
          aria-label={msg("查询条件")}
        >
          <div>
            {msg("NPC 阵营")}
            <Select
              label={msg("NPC 阵营")}
              value={faction}
              onValueChange={(v) => {
                setFaction(v);
                reset();
              }}
              options={[
                { label: msg("全部阵营"), value: "" },
                ...(catalog.data?.factions ?? []).map((f) => ({
                  label: nameOf(f),
                  value: String(f.id),
                })),
              ]}
            />
          </div>
          <div>
            {msg("NPC 军团")}
            <div className="ms-npc">
              {corp && (
                <EveImage id={corp} kind="corporation" className="ms-product" />
              )}
              <SearchableSelect
                label={msg("NPC 军团")}
                value={corp}
                options={corps.map((c) => ({
                  value: String(c.id),
                  label: [
                    ...new Set(
                      [nameOf(c), getLocale() === "en" ? c.zh : c.en].filter(
                        Boolean,
                      ),
                    ),
                  ].join(" · "),
                }))}
                onValueChange={(v) => {
                  setPicked(v);
                  reset();
                }}
              />
            </div>
          </div>
          <div>
            {msg("市场")}
            <Select
              label={msg("市场")}
              value={region}
              options={markets.map(([value, label]) => ({ value, label }))}
              onValueChange={(v) => {
                setRegion(v);
                reset();
              }}
            />
          </div>
          <div>
            {msg("售价依据")}
            <Select
              label={msg("售价依据")}
              value={mode}
              options={[
                { value: "sell", label: msg("最低卖单") },
                { value: "buy", label: msg("最高买单") },
              ]}
              onValueChange={(v) => {
                setMode(v === "buy" ? "buy" : "sell");
                reset();
              }}
            />
          </div>
          <TextField
            label={msg("税费 / %")}
            type="number"
            inputMode="decimal"
            min={0}
            max={100}
            step="0.01"
            value={tax}
            onChange={(e) => {
              setTax(e.target.value);
              reset();
            }}
            error={invalid ? msg("税费须为 0 至 100") : undefined}
          />
        </section>
        <div className="mn-tools">
          <SearchBox
            label={msg("搜索兑换物品")}
            value={search}
            onChange={(v) => {
              setSearch(v);
              reset();
            }}
          />
          <small role={invalid ? "alert" : undefined}>
            {invalid && !filterOpen
              ? msg("税费须为 0 至 100")
              : quote?.observed_at &&
                [
                  quote.source || "ESI / Fuzzwork",
                  new Date(quote.observed_at).toLocaleString(getLocale()),
                ].join(" · ")}
          </small>
          <Select
            label={msg("排序")}
            options={[
              { value: "efficiency", label: msg("单位点数收益") },
              { value: "profit", label: msg("预计收益") },
              { value: "lp", label: msg("LP 成本") },
              { value: "name", label: msg("物品名称") },
            ]}
            value={sort}
            onValueChange={(v) => {
              setSort(v);
              reset();
            }}
          />
          <button
            type="button"
            className="mn-link ms-lp-reset"
            onClick={() => {
              setFilterOpen(false);
              setFaction("");
              setPicked("1000130");
              setRegion(markets[0][0]);
              setMode("sell");
              setTax("0");
              setSearch("");
              setSort("efficiency");
              reset();
            }}
          >
            {msg("重置")}
          </button>
          <Refresh pending={pending} onClick={refresh} />
        </div>
        {failed && <Failure error={failed.error} retry={refresh} />}
        {catalog.isPending ? (
          <Loading />
        ) : !corp ? (
          !failed && <StateBlock state="empty" title={msg("没有匹配的军团")} />
        ) : (
          !offers.isError && (
            <section
              className="mn-table"
              aria-label={msg("兑换项目")}
              aria-busy={pending}
            >
              <div className="mn-scroll" key={current} onKeyDown={gridKeyDown}>
                {pageRows.length ? (
                  <table className="ms-lp-grid" aria-label={msg("兑换项目")}>
                    <thead>
                      <tr>
                        {labels.map((label) => (
                          <th key={label} scope="col">
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {pageRows.map((r) => (
                        <Fragment key={r.offer.offer_id}>
                          <tr
                            className="ms-lp-offer"
                            data-open={selected === r}
                          >
                            <td>{item(r)}</td>
                            {[
                              points(r),
                              <Amount key="cost" value={r.cost} />,
                              <Amount key="value" value={r.revenue} />,
                              gain(r),
                              efficiency(r),
                            ].map((value, i) => (
                              <td key={labels[i + 1]}>
                                <small aria-hidden>{labels[i + 1]}</small>
                                {value}
                              </td>
                            ))}
                          </tr>
                          {selected === r && (
                            <tr>
                              <td
                                className="ms-lp-extra"
                                colSpan={labels.length}
                              >
                                {details}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <StateBlock
                    state={pending ? "loading" : "empty"}
                    title={
                      pending
                        ? waiting
                        : msg(
                            search
                              ? "没有匹配的兑换项目"
                              : "该军团暂无兑换项目",
                          )
                    }
                  />
                )}
              </div>
              {!!pageRows.length && (
                <footer className="mn-pagination">
                  <span aria-live="polite">
                    {pending
                      ? waiting
                      : msg(
                          "{0}–{1} / {2} 条",
                          num((current - 1) * size + 1),
                          num((current - 1) * size + pageRows.length),
                          num(rows.length),
                        )}
                  </span>
                  {pages > 1 && (
                    <PageControls
                      busy={pending}
                      page={current}
                      pages={pages}
                      back={current > 1 ? () => turn(current - 1) : undefined}
                      next={
                        current < pages ? () => turn(current + 1) : undefined
                      }
                    />
                  )}
                </footer>
              )}
            </section>
          )
        )}
      </div>
      {!!rows.length && !invalid && quote && (
        <Distribution
          title={msg("本页单位收益")}
          points={rows
            .slice((current - 1) * size, current * size)
            .flatMap((r) =>
              r.efficiency === null
                ? []
                : [
                    {
                      label: name(r.offer.type_id),
                      value: r.efficiency,
                      unit: "ISK/" + r.point,
                    },
                  ],
            )}
        />
      )}
      <details className="ms-method">
        <summary>{msg("计算口径与数据来源")}</summary>
        <p>
          {msg(
            "收益 = 产出估值 × (1 − 税费) − 商店 ISK − 兑换材料 − 制造材料。材料按所选市场最低卖单估价；蓝图按 ME 0 和流程数计算，不含制造安装费与运输成本。",
          )}
        </p>
        <p>
          {msg(
            "市场价格仅供参考，不保证成交。LP 与 AK 分别排序，同时消耗两种点数时不计算单位收益。",
          )}
        </p>
        ESI · SDE {shop?.sde_build ?? catalog.data?.build ?? "—"}
      </details>
    </div>
  );
}
