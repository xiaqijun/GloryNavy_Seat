import { useState } from "react";
import { availability, catalogRows, type Row } from "./rules";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Settings2, Pencil, Coins, ChevronRight } from "lucide-react";
import { msg, getLocale } from "@/lib/i18n";
import { RewardSummary } from "@/components/reward-summary";
import { IconAction } from "@/components/ui/icon-action";
import { Editor } from "@/modules/exchange/catalog-page";
import { getCatalog, type CatalogEntry } from "@/modules/exchange/catalog-api";
import { getContext, type Context } from "@/modules/exchange/api";
import {
  getRewardSettings,
  type Reward,
  type Shop,
} from "@/modules/exchange/rewards-api";
import {
  RateForm,
  SourceForm,
  RewardForm,
} from "@/modules/exchange/configuration-forms";
import { Button, Status, Select, SearchBox } from "../../ui";
import { DataTable } from "../../table";
import { Loading, Failure, Refresh } from "../shared";
type Dialog =
  | { kind: "edit"; entry?: CatalogEntry }
  | { kind: "rate"; shop: Shop }
  | { kind: "source"; source: Context["sources"][number] }
  | { kind: "offer"; reward: Reward };
export default function Catalog({
  user,
  csrf,
}: {
  user: string;
  csrf: string;
}) {
  const client = useQueryClient();
  const [dialog, show] = useState<Dialog | null>(null);
  const [term, find] = useState(""),
    [state, filter] = useState("all"),
    [page, turn] = useState(1);
  const list = useQuery({
    queryKey: ["catalog", "all", user],
    queryFn: ({ signal }) => getCatalog(signal),
  });
  const config = useQuery({
    queryKey: ["exchange", "reward-settings", user],
    queryFn: async ({ signal }) => {
      const [context, shop] = await Promise.all([
        getContext(signal),
        getRewardSettings(signal),
      ]);
      return { context, shop };
    },
  });
  const close = () => show(null);
  const done = () => {
    close();
    void client.invalidateQueries({ queryKey: ["catalog"] });
    void client.invalidateQueries({ queryKey: ["exchange"] });
  };
  if (list.isPending) return <Loading />;
  if (list.isError)
    return <Failure error={list.error} retry={() => void list.refetch()} />;
  const settings = config.isSuccess ? config.data : undefined;
  const needsSettings =
    state === "listed" || state === "hidden" || state === "empty";
  const rows = catalogRows(
    list.data,
    settings?.shop.rewards,
    term,
    state === "empty" ? "listed" : state,
  ).filter(({ offer }) =>
    state === "empty"
      ? offer?.stock === 0
      : state !== "listed" || offer?.stock !== 0,
  );
  const size = 14,
    active = Math.min(page, Math.max(1, Math.ceil(rows.length / size)));
  const status = (r: Row) => {
    switch (availability(r)) {
      case "archived":
        return <Status tone="plain">{msg("已停用")}</Status>;
      case "listed":
        if (r.offer?.stock === 0)
          return <Status tone="plain">{msg("已兑完")}</Status>;
        return <Status tone="mint">{msg("已上架")}</Status>;
      case "hidden":
        return <Status tone="gold">{msg("未上架")}</Status>;
      default:
        return "—";
    }
  };
  const actions = ({ entry, offer }: Row) => (
    <div className="ma-actions">
      <IconAction
        label={msg("编辑 {0}", entry.name)}
        onClick={() => show({ kind: "edit", entry })}
      >
        <Pencil />
      </IconAction>
      {!!settings?.shop.admin && !entry.archived && offer && (
        <IconAction
          label={msg("兑换设置") + " · " + entry.name}
          onClick={() => show({ kind: "offer", reward: offer })}
        >
          <Settings2 />
        </IconAction>
      )}
    </div>
  );
  const price = ({ entry, offer }: Row) => {
    if (!offer || entry.archived) return "—";
    const status = offer.pricing?.automatic && offer.pricing.status;
    const value = msg(
      "{0} 币",
      (offer.coins_minor / 100).toLocaleString(getLocale()),
    );
    if (status !== "failed" && status !== "incomplete") return value;
    return (
      <span title={msg("上次核价未完成，保留原价值")}>
        {value}{" "}
        <Status tone="gold">
          {status === "failed" ? msg("核价失败") : msg("报价不完整")}
        </Status>
      </span>
    );
  };
  const value = ({ entry, offer }: Row) =>
    offer && !entry.archived && offer.isk_value > 0
      ? offer.isk_value.toLocaleString(getLocale())
      : "—";
  const stock = ({ entry, offer }: Row) =>
    offer && !entry.archived ? offer.stock.toLocaleString(getLocale()) : "—";
  return (
    <div className="ma-page ma-catalog">
      {settings?.shop.admin && (
        <div className="mn-card ma-actions mt-rates">
          <Button
            variant="outline"
            onClick={() => show({ kind: "rate", shop: settings.shop })}
          >
            <Coins size={18} />
            {msg("果壳币价值")}
            <b>
              {settings.shop.isk_per_coin?.toLocaleString(getLocale()) ?? "—"}{" "}
              ISK
            </b>
            <Pencil size={14} />
          </Button>
          {settings.context.sources.map((source) => (
            <Button
              key={source.id}
              variant="outline"
              onClick={() => show({ kind: "source", source })}
            >
              {msg("{0}兑换比例", source.id === "pap" ? "PAP" : source.name)}
              <b>
                1 → {(source.minor_per_unit / 100).toLocaleString(getLocale())}{" "}
                {msg("果壳币")}
              </b>
              {source.mode && (
                <small>
                  {source.mode === "automatic"
                    ? msg("自动兑换")
                    : msg("手动兑换")}
                </small>
              )}
              <Pencil size={14} />
            </Button>
          ))}
        </div>
      )}
      <div className="ma-row">
        <div className="ma-actions">
          <SearchBox
            label={msg("搜索奖励")}
            value={term}
            onChange={(v) => {
              find(v);
              turn(1);
            }}
          />
          <Select
            label={msg("上架状态")}
            value={state}
            onValueChange={(v) => {
              filter(v);
              turn(1);
            }}
            options={[
              { value: "all", label: msg("全部状态") },
              { value: "listed", label: msg("已上架") },
              { value: "empty", label: msg("已兑完") },
              { value: "hidden", label: msg("未上架") },
              { value: "archived", label: msg("已停用") },
            ]}
          />
          <Refresh
            pending={list.isFetching || config.isFetching}
            onClick={() => {
              void list.refetch();
              void config.refetch();
            }}
          />
        </div>
        <div className="ma-actions">
          <Link className="mn-link" to="/exchange">
            {msg("兑换中心")} <ChevronRight size={16} />
          </Link>

          <Button onClick={() => show({ kind: "edit" })}>
            <Plus />
            {msg("新增奖励")}
          </Button>
        </div>
      </div>
      {config.isError && (
        <Failure error={config.error} retry={() => void config.refetch()} />
      )}
      {config.isPending && <p role="status">{msg("正在读取")}</p>}
      {(!needsSettings || settings) && (
        <DataTable<Row>
          label={msg("奖励库")}
          rows={rows.slice((active - 1) * size, active * size)}
          rowKey={(r) => r.entry.id}
          total={rows.length}
          page={active}
          size={size}
          onPage={turn}
          status={
            !rows.length
              ? {
                  state: "empty",
                  title:
                    term.trim() || state !== "all"
                      ? msg("暂无匹配奖励")
                      : msg("暂无奖励"),
                }
              : undefined
          }
          columns={[
            {
              id: "name",
              label: msg("奖励名称"),
              width: "19%",
              cell: ({ entry }) => (
                <Button
                  variant="link"
                  className="mn-link"
                  onClick={() => show({ kind: "edit", entry })}
                >
                  {entry.name}
                </Button>
              ),
            },
            {
              id: "items",
              label: msg("奖励内容"),
              cell: (r) => <RewardSummary rewards={r.entry.content} compact />,
            },
            {
              id: "value",
              label: msg("每份价值") + " / ISK",
              width: "15%",
              align: "right",
              cell: value,
            },
            {
              id: "price",
              label: msg("兑换价格"),
              width: "14%",
              align: "right",
              cell: (r) => (
                <>
                  <b>{price(r)}</b>
                  {r.offer?.pricing && !r.entry.archived && (
                    <small className="ma-price-mode">
                      {r.offer.pricing.automatic
                        ? msg("自动核价")
                        : msg("手动定价")}
                    </small>
                  )}
                </>
              ),
            },
            {
              id: "stock",
              label: msg("库存"),
              width: "8%",
              align: "right",
              cell: stock,
            },
            { id: "status", label: msg("状态"), width: "10%", cell: status },
            {
              id: "actions",
              label: msg("操作"),
              width: "116px",
              cell: actions,
            },
          ]}
          mobileRow={(r) => (
            <div className="ma-mobile">
              <div className="ma-row">
                <b>{r.entry.name}</b>
                {status(r)}
              </div>
              <RewardSummary rewards={r.entry.content} compact />
              {r.offer && !r.entry.archived && (
                <small>
                  {msg("每份价值")} {value(r)} ISK
                </small>
              )}
              <div className="ma-row">
                <span>
                  {price(r)} · {msg("库存")} {stock(r)}
                </span>
                {actions(r)}
              </div>
            </div>
          )}
        />
      )}
      {dialog?.kind === "edit" && (
        <Editor entry={dialog.entry} csrf={csrf} close={close} done={done} />
      )}
      {dialog?.kind === "rate" && (
        <RateForm shop={dialog.shop} csrf={csrf} done={done} close={close} />
      )}
      {dialog?.kind === "source" && (
        <SourceForm
          source={dialog.source}
          csrf={csrf}
          done={done}
          close={close}
        />
      )}
      {dialog?.kind === "offer" && (
        <RewardForm
          reward={dialog.reward}
          csrf={csrf}
          done={done}
          close={close}
        />
      )}
    </div>
  );
}
