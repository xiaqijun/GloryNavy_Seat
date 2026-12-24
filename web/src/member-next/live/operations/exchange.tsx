import { FormChoice } from "@/components/ui/form-choice";
import { useState, type ComponentProps } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Coins, Gift, ReceiptText, ScrollText, Settings2 } from "lucide-react";
import { msg } from "@/lib/i18n";
import { EveImage } from "@/components/eve-image";
import { RewardSummary } from "@/components/reward-summary";
import { useToast } from "@/components/ui/toast-context";
import { getContext } from "@/modules/exchange/api";
import {
  getShop,
  getOrders,
  type Order,
  type Shop,
  type Reward,
} from "@/modules/exchange/rewards-api";
import { maxRewardUnits } from "@/modules/exchange/reward-quantity";
import {
  ClaimForm,
  DecisionForm,
  DeliveryInfo,
} from "@/modules/exchange/rewards-panel";
import { ContractInfo } from "@/modules/exchange/contract-info";
import { OrderRecord } from "@/modules/exchange/order-record";
import { WalletHistory } from "@/modules/exchange/page";
import { approvalLink, useApprovalEnabled } from "@/modules/approval/api";
import { Button, Select, SearchBox, StateBlock } from "../../ui";
import { formatNumber } from "../queue";
import { Failure, Loading, Refresh, Pair } from "../shared";
import { Paging, type BusinessProps } from "./common";
import { useBusinessParams } from "./params";
import {
  contains,
  filterRewards,
  listedShop,
  cancelAction,
  reviewableCancellation,
} from "./records";
import "@/modules/exchange/exchange.css";

const tabs = [
  { id: "shop", icon: Gift, label: msg("兑换商店") },
  { id: "orders", icon: ReceiptText, label: msg("兑换记录") },
  { id: "wallet", icon: ScrollText, label: msg("果壳币流水") },
];
export default function Exchange(props: BusinessProps) {
  const user = props.session.user_id;
  const { params, patch } = useBusinessParams();
  const view = tabs.find((t) => t.id === params.get("view"))?.id ?? "shop";
  const q = useQuery({
    queryKey: ["exchange", "listed", user],
    queryFn: ({ signal }) => listedShop((after) => getShop(after, signal)),
    refetchInterval: 60000,
    retry: false,
  });
  const info = q.isSuccess ? q.data : undefined;
  const money = (v: number | undefined) =>
    v == null ? "—" : formatNumber(v / 100);
  return (
    <div className="op-exchange">
      <div className="op-line">
        <nav className="op-tabs" aria-label={msg("兑换中心")}>
          {tabs.map((t) => (
            <button
              key={t.id}
              aria-current={view === t.id ? "page" : undefined}
              onClick={() => patch({ view: t.id, order: "" })}
            >
              <t.icon />
              {t.label}
            </button>
          ))}
        </nav>
        <div className="op-tools">
          {info?.isk_per_coin ? (
            <small>
              {msg("1 果壳币 = {0} ISK", formatNumber(info.isk_per_coin))}
            </small>
          ) : null}
          <Refresh pending={q.isFetching} onClick={() => void q.refetch()} />
        </div>
      </div>
      {q.isError ? (
        <Failure error={q.error} retry={q.refetch} />
      ) : (
        <div className="mn-card op-balance">
          <Pair label={msg("可用果壳币")}>{money(info?.available_minor)}</Pair>
          <Pair label={msg("已占用")}>{money(info?.reserved_minor)}</Pair>
          <Pair label={msg("累计支出")}>{money(info?.spent_minor)}</Pair>
          <Pair label={msg("累计收入")}>{money(info?.earned_minor)}</Pair>
        </div>
      )}
      {view === "wallet" ? (
        <div className="op-flow">
          <WalletHistory user={user} />
        </div>
      ) : view === "orders" ? (
        <Orders {...props} admin={!!info?.admin} />
      ) : info ? (
        <Store {...props} shop={info} />
      ) : q.isPending ? (
        <Loading />
      ) : null}
    </div>
  );
}
function Store({ session, shop }: BusinessProps & { shop: Shop }) {
  const { user_id: user, csrf_token: csrf } = session;
  const ctx = useQuery({
    queryKey: ["exchange", "context", user],
    queryFn: ({ signal }) => getContext(signal),
    refetchInterval: 60000,
  });
  const [search, filter] = useState("");
  const [category, setCategory] = useState("");
  const [available, toggle] = useState(false);
  const [quote, select] = useState<{ reward: Reward; shop: Shop } | null>(null);
  const toast = useToast();
  const client = useQueryClient();
  if (ctx.isError) return <Failure error={ctx.error} retry={ctx.refetch} />;
  if (ctx.isPending) return <Loading />;
  const chars = ctx.data.characters;
  const categories = {
    ship: msg("配装"),
    item: msg("物品"),
    isk: "ISK",
  };
  const categoryOf = (r: Reward) =>
    r.content?.fittings.length ? "ship" : r.type_id === "0" ? "isk" : "item";
  const rewards = filterRewards(shop, search, available, !!chars.length).filter(
    (r) => !category || categoryOf(r) === category,
  );
  return (
    <>
      <div className="op-tools op-store-tools">
        <Select
          label={msg("全部分类")}
          value={category}
          onValueChange={setCategory}
          options={[
            { value: "", label: msg("全部分类") },
            ...Object.entries(categories).map(([value, label]) => ({
              value,
              label,
            })),
          ]}
        />
        <FormChoice
          className="op-check"
          type="checkbox"
          checked={available}
          onChange={(isChecked) => toggle(isChecked)}
        >
          {msg("仅可兑换")}
        </FormChoice>
        <SearchBox
          label={msg("搜索奖励、物品或配装")}
          value={search}
          onChange={filter}
        />
        {shop.admin && (
          <Link className="mn-link" to="/rewards">
            <Settings2 size={16} />
            {msg("奖励库")}
          </Link>
        )}
      </div>
      {!chars.length && (
        <Link className="mn-link" to="/account">
          {msg("没有可用角色")} · {msg("我的角色")}
        </Link>
      )}
      {!shop.isk_per_coin && (
        <p role="status">{msg("管理员尚未配置果壳币价值")}</p>
      )}
      {rewards.length ? (
        <div className="op-catalog">
          {rewards.map((r) => {
            const possible = maxRewardUnits(r, shop);
            const name = r.name || "#" + r.type_id;
            const price =
              r.coins_minor > 0 && shop.isk_per_coin
                ? msg("{0} 币", formatNumber(r.coins_minor / 100))
                : msg("待定价");
            return (
              <article className="mn-card op-reward" key={r.id}>
                <div className="op-item">
                  {r.type_id !== "0" ? (
                    <EveImage kind="type" id={r.type_id} />
                  ) : (
                    <Coins />
                  )}
                  <span>
                    <small>{categories[categoryOf(r)]}</small>
                    <b>{name}</b>
                    <small>{formatNumber(r.isk_value)} ISK</small>
                  </span>
                </div>
                <div className="op-contents">
                  {r.content ? (
                    <RewardSummary compact rewards={r.content} />
                  ) : (
                    <span>
                      {msg("每份")} × {formatNumber(r.quantity)}
                    </span>
                  )}
                </div>
                <footer>
                  <strong>
                    <Coins size={16} />
                    {price}
                  </strong>
                  <small>
                    {msg("库存")} {formatNumber(r.stock)}
                  </small>
                  <Button
                    disabled={!possible || !chars.length}
                    aria-label={msg("兑换 {0}", name)}
                    onClick={() => select({ reward: r, shop })}
                  >
                    {!r.stock
                      ? msg("库存不足")
                      : shop.available_minor < r.coins_minor
                        ? msg("余额不足")
                        : msg("兑换")}
                  </Button>
                </footer>
              </article>
            );
          })}
        </div>
      ) : (
        <StateBlock
          state="empty"
          title={
            search || category || available
              ? msg("暂无符合条件的记录")
              : msg("暂无可兑换奖励")
          }
          action={search || category || available ? msg("重置筛选") : undefined}
          onAction={() => {
            filter("");
            setCategory("");
            toggle(false);
          }}
        />
      )}
      {quote && (
        <ClaimForm
          showBalance
          quote={quote}
          csrf={csrf}
          characters={chars}
          close={() => select(null)}
          done={() => {
            select(null);
            toast.success(msg("兑换已提交，等待发放"));
            void client.invalidateQueries({ queryKey: ["exchange"] });
            void client.invalidateQueries({ queryKey: ["approval"] });
          }}
        />
      )}
    </>
  );
}
type Decision = ComponentProps<typeof DecisionForm>["decision"];
function Orders({
  session,
  admin,
  canReview,
}: BusinessProps & { admin: boolean }) {
  const { user_id: user, csrf_token: csrf } = session;
  const unified = useApprovalEnabled();
  const standalone = admin && !unified;
  const { params, patch } = useBusinessParams();
  const target = params.get("order") || "";
  const [scope, setScope] = useState("mine");
  const all = standalone && scope === "all";
  const own = useQuery({
    queryKey: ["exchange", "context", user],
    queryFn: ({ signal }) => getContext(signal),
    enabled: all,
    refetchInterval: 60000,
  });
  const ownPilots = all && own.isSuccess ? own.data.characters : undefined;
  const [pages, turn] = useState([""]);
  const [draft, setDraft] = useState("");
  const search = target || draft;
  const filter = (value: string) => {
    if (target) patch({ order: "" }, true);
    setDraft(value);
  };
  const [decision, decide] = useState<Decision | null>(null);
  const [handoff, show] = useState<Order | null>(null);
  const client = useQueryClient();
  const toast = useToast();
  const before = pages[pages.length - 1];
  const q = useQuery({
    queryKey: ["exchange", "orders", user, all, before],
    queryFn: ({ signal }) => getOrders(all, before, signal),
    refetchInterval: 30000,
  });
  const next = q.isSuccess ? q.data.next_cursor : "";
  const orders = q.isSuccess
    ? q.data.items.filter((o) =>
        target
          ? o.id === target
          : contains(search, o.name, o.id, o.reference, o.recipient_name),
      )
    : [];
  const close = () => {
    decide(null);
    show(null);
  };
  const done = () => {
    close();
    toast.success(msg("兑换记录已更新"));
    void client.invalidateQueries({ queryKey: ["exchange"] });
    void client.invalidateQueries({ queryKey: ["approval"] });
  };
  return (
    <div className="op-list">
      <div className="op-tools">
        <SearchBox
          label={msg("搜索本页记录")}
          value={search}
          onChange={filter}
        />
        {standalone && (
          <Select
            label={msg("兑换记录")}
            value={scope}
            onValueChange={(v) => {
              setScope(v);
              turn([""]);
              filter("");
            }}
            options={[
              { value: "mine", label: msg("我的记录") },
              { value: "all", label: msg("全部记录") },
            ]}
          />
        )}
        <Refresh pending={q.isFetching} onClick={() => void q.refetch()} />
      </div>
      {all && own.isError && <Failure error={own.error} retry={own.refetch} />}
      {q.isError ? (
        <Failure error={q.error} retry={q.refetch} />
      ) : q.isPending ? (
        <Loading />
      ) : !orders.length ? (
        <StateBlock
          state="empty"
          title={search ? msg("暂无符合条件的记录") : msg("暂无兑换记录")}
          action={search ? msg("重置筛选") : undefined}
          onAction={() => filter("")}
        />
      ) : (
        <div className="exchange-record-list">
          {orders.map((o) => {
            const action = cancelAction(o, !all);
            return (
              <OrderRecord
                key={o.id}
                order={o}
                delivery={<DeliveryInfo order={o} />}
              >
                {admin && unified && canReview && (
                  <Button asChild variant="ghost">
                    <Link to={approvalLink("exchange", o.id)}>
                      {msg("前往审批中心")}
                    </Link>
                  </Button>
                )}
                {standalone && (
                  <Button variant="outline" onClick={() => show(o)}>
                    {msg("合同信息")}
                  </Button>
                )}
                {action && (
                  <Button
                    variant="outline"
                    onClick={() => decide({ order: o, state: action })}
                  >
                    {action === "withdrawn" ? msg("撤销兑换") : msg("申请取消")}
                  </Button>
                )}
                {all && reviewableCancellation(o, ownPilots) && (
                  <>
                    <Button
                      variant="outline"
                      onClick={() => decide({ order: o, state: "cancelled" })}
                    >
                      {msg("同意取消")}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => decide({ order: o, state: "pending" })}
                    >
                      {msg("驳回取消")}
                    </Button>
                  </>
                )}
              </OrderRecord>
            );
          })}
        </div>
      )}
      <Paging
        newer={pages.length > 1 ? () => turn(pages.slice(0, -1)) : undefined}
        older={
          next && !pages.includes(next)
            ? () => turn([...pages, next])
            : undefined
        }
      />
      {decision &&
        (decision.state === "withdrawn" ||
          decision.state === "cancel_requested" ||
          (all && reviewableCancellation(decision.order, ownPilots))) && (
          <DecisionForm
            decision={decision}
            csrf={csrf}
            close={close}
            done={done}
          />
        )}
      {handoff && standalone && (
        <ContractInfo
          user={user}
          csrf={csrf}
          order={orders.find((o) => o.id === handoff.id) ?? handoff}
          close={close}
        />
      )}
    </div>
  );
}
