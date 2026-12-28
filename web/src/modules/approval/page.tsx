import { FormChoice } from "@/components/ui/form-choice";
import { ReviewSplit } from "@/components/review-split";
import { FormInput, FormTextArea } from "@/components/ui/form-fields";
import { RecordGrid, type GridColumn } from "@/components/ui/record-grid";
import { SortButton, type SortDirection } from "@/components/ui/sort-button";
import { ReviewContext } from "@/components/review-context";
import { ReviewDialog } from "@/components/review-dialog";
import { PageTitle } from "@/app/page-title";
import { refreshApprovalQueue } from "./cache";
import { SearchInput } from "@/components/search-input";
import { normalizeSearch, useSearchDraft } from "@/lib/use-search-draft";
import { RepaymentSummary } from "@/modules/loan/repayment";
import { InstallmentList } from "@/modules/loan/case-detail";
import { loanState } from "@/modules/loan/state";
import { ReviewNote } from "@/modules/welfare/case-review-notes";
import { lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, useSearchParams } from "react-router-dom";
import {
  ChevronRight,
  Check,
  ClipboardCheck,
  Copy,
  History,
  Inbox,
  Layers3,
  PackageCheck,
  RefreshCw,
  Search,
  TriangleAlert,
} from "lucide-react";
import { useSession } from "@/modules/identity";
import { useManagementAccess } from "@/modules/access";
import { Button } from "@/components/ui/button";
import { IconAction } from "@/components/ui/icon-action";
import { EveImage } from "@/components/eve-image";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Modal } from "@/components/ui/dialog";
import { msg, getLocale } from "@/lib/i18n";
import * as welfare from "@/modules/welfare/api";
import type { ApprovalDensity } from "@/member-next/live/operations/approval-tools";
import { queueRewardSummary } from "./reward-summary";
import { RequestAction, RequestStatus, RequestTime, RequestTitle, RequestValue } from "./list-cells";
import * as loan from "@/modules/loan/api";
import { LoanPayment } from "@/modules/loan/payment-panel";
import { getContext, getQueue, getItem, refreshSource, lossQueueAmount, type QueueItem } from "./api";
import { capitalAmount } from "@/modules/welfare/capital-api";
import { settlementContractTitle } from "@/modules/welfare/contract-title";
import * as settlement from "@/modules/welfare/settlement-api";
import { contractCheckLabel, inactiveContractLabel } from "@/modules/welfare/contract-check";
import { canRetrySettlement, copyPolicy, handoffKey, hasSettlementRecipient } from "@/modules/welfare/settlement-safety";
import { SettlementWarning } from "./settlement-warning";
import { useToast } from "@/components/ui/toast-context";
import "./approval.css";
import "@/components/review-detail.css";

// Keep the member-only Ant menus out of the fallback approval route.
const ApprovalTools = lazy(() => import("@/member-next/live/operations/approval-tools"));

// The queue is used far more often than its detail forms. Fetch the existing
// business views only when an administrator opens an item.
const CaseView = lazy(() =>
  import("@/modules/welfare/page").then((module) => ({
    default: module.CaseView,
  })),
);
const ApprovalOrder = lazy(() =>
  import("@/modules/exchange/approval-order").then((module) => ({
    default: module.ApprovalOrder,
  })),
);
const preloadDetail = (source: string) => {
  if (source === "welfare") void import("@/modules/welfare/page");
  if (source === "exchange") void import("@/modules/exchange/approval-order");
};

const views = [
  { id: "pending", label: msg("待审批"), icon: Inbox },
  { id: "fulfillment", label: msg("待发放"), icon: PackageCheck },
  { id: "exceptions", label: msg("异常"), icon: TriangleAlert },
  { id: "history", label: msg("已处理"), icon: History },
];
const kinds = [
  { value: "", label: msg("全部类型") },
  { value: "srp", label: msg("军团补损") },
  { value: "solo", label: msg("PVP补损") },
  { value: "growth", label: msg("成长福利") },
  { value: "activity", label: msg("活动福利") },
  { value: "supercarrier", label: welfare.kinds.supercarrier },
  { value: "titan", label: welfare.kinds.titan },
  { value: "exchange", label: msg("奖励兑换") },
  { value: "loan", label: msg("贷款") },
];
const progress: Record<string, string> = {
  waiting_contract: msg("等待合同同步"),
  waiting_items: msg("等待合同明细"),
  awaiting_acceptance: msg("等待领取合同"),
  multiple_contracts: msg("存在多个交付合同"),
  mismatch: msg("合同内容不符"),
  issuer_unverified: msg("发放人未通过核验"),
  contract_claimed: msg("合同已用于其他发放"),
  contract_unavailable: msg("合同证据暂不可用"),
  evidence_unavailable: msg("合同证据暂不可用"),
  snapshot_required: msg("奖励快照不完整"),
  coins_review_required: msg("待确认发币"),
  coins_credited: msg("已发放"),
  finished: msg("合同已核对"),
  fulfilled: msg("合同已核对"),
};
const settlementStates: Record<string, string> = {
  pending: msg("批次待处理"),
  processing: msg("批次处理中"),
  completed: msg("批次已完成"),
  partial: msg("批次部分完成"),
  failed: msg("批次失败"),
};
const settlementProgress: Record<string, string> = {
  awaiting_acceptance: progress.awaiting_acceptance,
  waiting_contract: msg("等待合同"),
  contract_deleted: msg("合同已删除"),
  contract_cancelled: msg("合同已取消"),
  contract_rejected: msg("合同已拒绝"),
  contract_failed: msg("交付待核对"),
  contract_mismatch: msg("合同内容不匹配"),
  multiple_contracts: msg("合同重复"),
};
const settlementStatusLabel = (batch: settlement.SettlementBatch) => {
  if (batch.state === "completed") return settlementStates.completed;
  if (batch.state === "pending" && batch.contract_id && !batch.delivery_status) return settlementProgress.contract_failed;
  return contractCheckLabel(batch.delivery_status, batch.contract_check)
    || settlementProgress[batch.delivery_status || ""] || settlementStates[batch.state] || batch.state;
};
const settlementIsProcessed = (batch: settlement.SettlementBatch) =>
  batch.state === "completed" || batch.delivery_status === "awaiting_acceptance";
function settlementApplicant(batch: settlement.SettlementBatch, items: QueueItem[]) {
  return batch.applicant?.trim() ||
    (batch.account_id && items.find((item) => item.account_id === batch.account_id && item.applicant?.trim())?.applicant.trim());
}

const actionLabels: Record<string, string> = {
  approve: msg("已批准"),
  reject: msg("已驳回"),
  information: msg("要求补充"),
  approve_cancel: msg("已同意取消"),
  reject_cancel: msg("已驳回取消"),
  complete: msg("已完成"),
  release_coins: msg("已发放"),
  cancel: msg("已撤回"),
  void: msg("撤销批准"),
  delivery_check: msg("系统核验"),
  delivery: msg("系统核验"),
  pending: msg("已驳回取消"),
  cancelled: msg("已同意取消"),
};
const typeLabel = (v: QueueItem) =>
  v.source === "loan"
    ? msg("贷款")
    : v.source === "exchange"
    ? msg("奖励兑换")
    : v.kind.startsWith("growth_")
      ? msg("成长福利")
      : v.kind.startsWith("activity_")
        ? msg("活动福利")
      : welfare.kinds[v.kind] || v.kind;
const statusLabel = (v: QueueItem) =>
  v.source === "loan"
    ? loanState(v.state)
    : v.state === "cancel_requested"
    ? msg("取消待审核")
    : v.state === "pending" || ["approved", "executing"].includes(v.state)
      ? (v.source === "welfare" && v.status === "contract_unavailable" &&
          inactiveContractLabel((v.payload as welfare.Case).detail)) ||
        progress[v.status] || msg("等待合同同步")
      : welfare.states[v.state] ||
        { fulfilled: msg("已发放"), cancelled: msg("已取消") }[v.state] ||
        v.state;
const date = (v: string) =>
  new Date(v).toLocaleString(getLocale(), {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
const queueForView = (params: URLSearchParams, view: string) => {
  const next = new URLSearchParams(params);
  for (const key of ["cursor", "source", "id", "batch", "status", "mine"])
    next.delete(key);
  next.set("view", view);
  return next;
};
export default function ApprovalPage() {
  const s = useSession();
  if (s.isError) return <p role="alert">{s.error.message}</p>;
  if (!s.data) return <p role="status">{msg("正在读取")}</p>;
  if (!s.data.session) return <Navigate to="/" replace />;
  return (
    <Workspace user={s.data.session.user_id} csrf={s.data.session.csrf_token} />
  );
}
function canHandle(item: QueueItem, user: string) {
  return !!user && !!item.account_id && item.account_id !== user && !item.stale &&
    item.source_status !== "stale" && item.source_status !== "unavailable";
}

export function Workspace({ user, csrf, member = false }: { user: string; csrf: string; member?: boolean }) {
  const [params, setParams] = useSearchParams();
  const [density, setDensity] = useState<ApprovalDensity>(60);
  const client = useQueryClient();
  const view = params.get("view") || "pending";
  const tab = view === "information" ? "pending" : view;
  const defaultSort = tab === "history" ? "time_desc" : "time_asc";
  const sortParam = params.get("sort") || "";
  const sort = ["time_desc", "time_asc", "id_desc", "id_asc"].includes(sortParam)
    ? sortParam
    : defaultSort;
  const [search, setSearch] = useSearchDraft(params.get("q") || "");
  const [moreOpen, setMoreOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [settling, setSettling] = useState(false);
  const toast = useToast();
  const context = useQuery({
    queryKey: ["approval", "context", user],
    queryFn: ({ signal }) => getContext(false, signal),
    refetchInterval: 60000,
    staleTime: 30000,
    refetchOnWindowFocus: false,
  });
  const people = useQuery({
    queryKey: ["approval", "context", user, "people", context.data?.sources,
      context.data?.corporations.map((corp) => corp.id), context.data?.unavailable],
    queryFn: ({ signal }) => getContext(true, signal),
    enabled: moreOpen && context.isSuccess && context.data.allowed,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const query = new URLSearchParams(params);
  query.delete("source");
  query.delete("id");
  query.delete("batch");
  if (!query.has("view")) query.set("view", "pending");
  const q = useQuery({
    queryKey: ["approval", "queue", user, query.toString()],
    queryFn: ({ signal }) => getQueue(query, signal),
    enabled: context.data?.allowed === true,
    refetchInterval: 30000,
    staleTime: tab === "history" ? 30000 : 15000,
    refetchOnWindowFocus: false,
  });
  const source = params.get("source");
  const sourceID = params.get("id");
  const directKey = (source === "welfare" || source === "exchange") && sourceID ? source + ":" + sourceID : "";
  const batchTab = tab === "fulfillment" || tab === "history";
  const showSettlements = batchTab || !!directKey || params.has("batch");
  const { access } = useManagementAccess(showSettlements);
  const administer = showSettlements && access.isSuccess && access.data.administrator;
  const restricted = ["kind", "corporation", "account", "status", "from", "until", "mine", "cursor"]
    .some(key => !!params.get(key));
  const term = params.get("q")?.trim().toUpperCase() || "";
  const recent = batchTab && !restricted && !term;
  const reference = batchTab && !restricted && /^BATCH-\d{8}-(?:\d{6,}|[A-F\d]{8}(?:-[A-F\d]{4}){3}-[A-F\d]{12})$/.test(term) ? term : "";
  const pageKeys = new Set(batchTab ? q.data?.items
    .filter(row => row.source === "welfare" || row.source === "exchange")
    .map(row => row.source + ":" + row.id) : []);
  const keys = new Set(pageKeys);
  if (directKey) keys.add(directKey);
  const sources = [...keys].sort();
  const needLookup = sources.length > 0 || !!reference;
  const loadBatches = context.data?.allowed === true && administer;
  const batches = useQuery({
    queryKey: ["welfare", "settlements", user],
    queryFn: ({ signal }) => settlement.list(signal),
    enabled: loadBatches && recent,
    refetchInterval: 30000,
    staleTime: 15000,
    refetchOnWindowFocus: false,
  });
  const resolved = useQuery({
    queryKey: ["welfare", "settlements", user, "lookup", sources, reference],
    queryFn: ({ signal }) => settlement.lookup(sources, reference, signal),
    enabled: loadBatches && needLookup && !q.isPending,
    refetchInterval: 30000,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  // The cursor is bound to the current filters and user. Start the next page
  // while this one is visible, before warming unrelated views.
  useEffect(() => {
    if (
      context.data?.allowed !== true || q.isPlaceholderData || !q.data?.next_cursor ||
      q.data.unavailable.length > 0
    ) return;
    const next = new URLSearchParams(params);
    next.delete("cursor");
    next.delete("source");
    next.delete("id");
    next.delete("batch");
    next.set("cursor", q.data.next_cursor);
    if (!next.has("view")) next.set("view", "pending");
    void client.prefetchQuery({
      queryKey: ["approval", "queue", user, next.toString()],
      queryFn: ({ signal }) => getQueue(next, signal),
      staleTime: 30_000,
    });
  }, [client, context.data?.allowed, params, q.data, q.isPlaceholderData, user]);
  // History is the most frequently visited secondary view. Warm its exact
  // filter query once the current page is usable, so a click can render from
  // the cache while the periodic refresh keeps the visible view current.
  useEffect(() => {
    if (context.data?.allowed !== true || tab === "history" || !q.data) return;
    const history = queueForView(params, "history");
    const timer = window.setTimeout(() => {
      void client.prefetchQuery({
        queryKey: ["approval", "queue", user, history.toString()],
        queryFn: ({ signal }) => getQueue(history, signal),
        staleTime: 30_000,
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [client, context.data?.allowed, params, q.data, tab, user]);
  const warmView = (target: string) => {
    if (context.data?.allowed !== true || target === tab) return;
    const next = queueForView(params, target);
    void client.prefetchQuery({
      queryKey: ["approval", "queue", user, next.toString()],
      queryFn: ({ signal }) => getQueue(next, signal),
      staleTime: 30_000,
    });
  };
  const applyFilters = (changes: Record<string, string>) => {
    setSelected(new Set());
    const next = new URLSearchParams(params);
    for (const key of ["cursor", "source", "id", "batch"]) next.delete(key);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next);
  };
  const change = (key: string, value: string) =>
    applyFilters(key === "view" ? { view: value, status: "", mine: "" } : { [key]: value });
  const close = () => {
    const p = new URLSearchParams(params);
    p.delete("source");
    p.delete("id");
    p.delete("batch");
    setParams(p, { replace: true });
  };
  const done = async () => {
    const source = params.get("source");
    close();
    if (source) {
      try {
        await refreshSource(source, csrf);
      } catch {
        toast.error(msg("操作已完成，列表同步失败，请稍后刷新"));
      }
    }
    refreshApprovalQueue(client, user);
    void client.invalidateQueries({ queryKey: ["approval", "context", user] });
    void client.invalidateQueries({ queryKey: ["approval", "detail", user] });
    for (const key of ["welfare", "exchange", "loan", "requests"])
      void client.invalidateQueries({ queryKey: [key] });
  };
  const checkingBatches = access.isPending || (administer &&
    ((recent && batches.isPending) || (needLookup && resolved.isPending)));
  const batchError = showSettlements && (access.isError || (administer &&
    ((recent && batches.isError) || (needLookup && resolved.isError))));
  const blockHandoff = showSettlements && (checkingBatches || batchError);
  const lookup = administer && needLookup && resolved.isSuccess ? resolved.data : undefined;
  // Recent batches only supplement the unrestricted first page (legacy rows
  // and contracts awaiting collection). Only exact links can hide a source.
  const shown = new Map<string, settlement.SettlementBatch>();
  if (administer && recent && batches.isSuccess) {
    for (const batch of batches.data.items)
      if (!batch.entries?.length || batch.delivery_status === "awaiting_acceptance") shown.set(batch.id, batch);
  }
  for (const key of pageKeys) {
    const batch = lookup?.bySource.get(key);
    if (batch) shown.set(batch.id, batch);
  }
  for (const batch of lookup?.matches ?? []) shown.set(batch.id, batch);
  const visibleBatches = [...shown.values()].filter(batch =>
    tab === (settlementIsProcessed(batch) ? "history" : "fulfillment"));
  const directBatch = lookup?.bySource.get(directKey);
  // An occupied request can still have a cancellation to reject. Check a
  // pending deep link even when its source is not on the first queue page.
  const checkCancellation = !!directBatch && tab === "pending" && !params.has("batch");
  const cancellation = useQuery({
    queryKey: ["approval", "detail", user, source, sourceID],
    queryFn: ({ signal }) => getItem(source ?? "", sourceID ?? "", signal),
    enabled: checkCancellation,
    refetchOnMount: "always",
    retry: false,
  });
  const reviewingCancellation = checkCancellation && cancellation.isSuccess &&
    cancellation.data.state === "cancel_requested";
  const waitingForSource = checkCancellation && (!cancellation.isSuccess || !cancellation.isFetchedAfterMount);
  const batchID = (administer && params.get("batch")) ||
    (reviewingCancellation || waitingForSource ? undefined : directBatch?.id);
  const openBatch = (id: string) => {
    const next = new URLSearchParams(params);
    next.delete("source");
    next.delete("id");
    next.set("batch", id);
    setParams(next);
  };
  const standalone =
    tab === "fulfillment" && administer && !blockHandoff
      ? (q.data?.items ?? [])
          .filter((item) => !lookup?.bySource.has(`${item.source}:${item.id}`))
          .filter((item): item is QueueItem & { source: "welfare" | "exchange" } =>
            item.source === "welfare" || item.source === "exchange")
      : [];
  // Keep the operator's own requests readable but out of every selection path.
  const selectable = standalone.filter(item => canHandle(item, user));
  const selectedItems = selectable.filter((v) => selected.has(`${v.source}:${v.id}`));
  const selectedAccount = selectedItems[0]?.account_id || "";
  const batchItems = selectedAccount
    ? selectable.filter((v) => v.account_id === selectedAccount)
    : selectable.length > 0
      ? selectable.filter((v) => v.account_id === selectable[0].account_id)
      : [];
  const allSelected = batchItems.length > 0 && batchItems.every((v) => selected.has(`${v.source}:${v.id}`));
  const refreshSettlements = () => {
    refreshApprovalQueue(client, user);
    void client.invalidateQueries({ queryKey: ["welfare", "settlements", user] });
    void client.invalidateQueries({ queryKey: ["requests", user] });
    void client.invalidateQueries({ queryKey: ["exchange", "orders", user] });
  };
  const submitSettlement = async () => {
    if (!administer || blockHandoff || !selectedItems.length || settling) return;
    setSettling(true);
    try {
      const created = await settlement.create(
        csrf,
        selectedItems.map((item) => ({ source: item.source, id: item.id })),
      );
      setSelected(new Set());
      toast.success(msg("已创建合并批次"));
      openBatch(created.batch.id);
      refreshSettlements();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : msg("批量结算失败，请重试"));
    } finally {
      setSettling(false);
    }
  };
  const unavailable = [
    ...new Set([
      ...(context.data?.unavailable || []),
      ...(q.data?.unavailable || []),
    ]),
  ];
  const staleSources = Object.entries(q.data?.source_status || {})
    .filter(([, status]) => status === "stale")
    .map(([source]) => source);
  if (context.isError)
    return (
      <p role="alert">
        {context.error.message}
        <Button onClick={() => void context.refetch()}>{msg("重试")}</Button>
      </p>
    );
  if (!context.data) return <p role="status">{msg("正在读取")}</p>;
  if (!context.data.allowed)
    return (
      <p role="alert">
        {unavailable.length
          ? msg("审批中心暂不可用，请重试")
          : msg("无权访问审批中心")}
        <Button onClick={() => void context.refetch()}>{msg("重试")}</Button>
      </p>
    );
  const kind = {
    label: msg("业务类型"),
    value: params.get("kind") || "",
    options: kinds,
    onValueChange: (value: string) => change("kind", value),
  };
  const corporation = {
    label: msg("军团"),
    value: params.get("corporation") || "",
    options: [
      { value: "", label: msg("全部军团") },
      ...context.data.corporations.map((c) => ({ value: c.id, label: c.name })),
    ],
    onValueChange: (value: string) => change("corporation", value),
  };
  const status = tab === "pending" ? {
    label: msg("待办类型"),
    value: view === "information" ? view : params.get("status") || "",
    options: [
      { value: "", label: msg("全部待审批") },
      { value: "submitted", label: msg("申请") },
      { value: "cancel_requested", label: msg("申请取消") },
      { value: "information", label: msg("待补充") },
    ],
    onValueChange: (value: string) => applyFilters({
      view: value === "information" ? "information" : "pending",
      status: value === "information" ? "" : value,
    }),
  } : {
    label: msg("状态"),
    value: params.get("status") || "",
    options: [
      { value: "", label: msg("全部状态") },
      ...(tab === "history"
        ? [
            { value: "approved", label: kind.value === "loan" ? msg("待放款") : msg("已批准") },
            ...((!kind.value || kind.value === "loan") && context.data.sources.includes("loan") ? [
              { value: "active", label: msg("还款中") },
              { value: "defaulted", label: msg("已逾期") },
              { value: "settled", label: msg("已结清") },
            ] : []),
            { value: "completed", label: msg("已完成") },
            { value: "fulfilled", label: msg("已发放") },
            { value: "rejected", label: msg("已驳回") },
            { value: "cancelled", label: msg("已取消") },
          ]
        : Object.entries(progress)
            .filter(([key]) =>
              tab === "fulfillment"
                ? [
                    "waiting_contract",
                    "waiting_items",
                    "awaiting_acceptance",
                    "coins_review_required",
                  ].includes(key)
                : [
                    "mismatch",
                    "multiple_contracts",
                    "issuer_unverified",
                    "contract_claimed",
                    "contract_unavailable",
                    "evidence_unavailable",
                    "snapshot_required",
                  ].includes(key),
            )
            .map(([value, label]) => ({ value, label }))),
    ],
    onValueChange: (value: string) => change("status", value),
  };
  const mine = tab === "history" && (
    <FormChoice
      className="approval-checkbox"
      type="checkbox"
      checked={params.get("mine") === "true"}
      onChange={(isChecked) => change("mine", isChecked ? "true" : "")}
    >
      {msg("我处理的")}
    </FormChoice>
  );
  const peopleAvailable = people.isSuccess && people.data.allowed && !people.isFetching;
  const applicant = {
    label: msg("申请人"),
    value: params.get("account") || "",
    options: [
      { value: "", label: member ? msg("全部申请人") : msg("全部人员") },
      ...(peopleAvailable ? people.data.people : []).map((person) => ({ value: person.id, label: person.name })),
    ],
    onValueChange: (value: string) => change("account", value),
  };
  const applicantHint = (
    <>
      {people.isFetching && <span className="approval-filter-hint" role="status">{msg("正在读取申请人")}</span>}
      {(people.isError || (people.isSuccess && !people.data.allowed)) && <span className="approval-filter-hint approval-filter-error" role="alert">{msg("申请人筛选暂不可用")}</span>}
    </>
  );
  const refresh = (
    <IconAction
      className="approval-refresh"
      disabled={q.isFetching || context.isFetching}
      aria-busy={q.isFetching || context.isFetching}
      label={msg("刷新")}
      onClick={() => {
        refreshApprovalQueue(client, user);
        if (showSettlements) {
          void access.refetch();
          void client.invalidateQueries({ queryKey: ["welfare", "settlements", user] });
        }
        void client.invalidateQueries({ queryKey: ["approval", "context", user] });
      }}
    >
      <RefreshCw size={17} />
    </IconAction>
  );
  const resetFilters = (clearSearch: boolean) => {
    if (clearSearch) setSearch("");
    setSelected(new Set());
    const next = new URLSearchParams({ view: member ? tab : view });
    const keyword = params.get("q");
    if (!clearSearch && keyword) next.set("q", keyword);
    setParams(next);
  };
  return (
    <div className="approval-page" data-density={member ? density : undefined}>
      {member ? (
        <ApprovalTools
          open={moreOpen}
          onOpenChange={setMoreOpen}
          density={density}
          onDensity={setDensity}
          kind={kind}
          corporation={corporation}
          status={status}
          applicant={applicant}
          applicantHint={applicantHint}
          mine={mine}
          refresh={refresh}
          params={params}
          sort={sort}
          defaultSort={defaultSort}
          hasSearch={!!(search || params.get("q"))}
          count={unavailable.length ? undefined : q.data?.counts[view]}
          onChange={applyFilters}
          onReset={resetFilters}
        />
      ) : <PageTitle>{msg("审批中心")}</PageTitle>}
      <div className="approval-layout">
        <nav className="approval-tabs" aria-label={msg("审批视图")}>
          {views.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={tab === id ? "active" : ""}
              aria-current={tab === id ? "page" : undefined}
              onPointerEnter={() => warmView(id)}
              onFocus={() => warmView(id)}
              onClick={() => change("view", id)}
            >
              <Icon size={16} aria-hidden="true" />
              <span className="approval-tab-label">{tab === id && view === "information" ? msg("待补充") : label}</span>
              <span className="approval-tab-count">
                {unavailable.length || q.isError ? "—" : (q.data?.counts[tab === id ? view : id] ?? "—")}
              </span>
            </button>
          ))}
        </nav>
        <div className="approval-results">
          <form
            className="approval-filters"
            aria-label={msg("筛选")}
            onSubmit={(e) => {
              e.preventDefault();
              const next = normalizeSearch(search);
              setSearch(next);
              change("q", next);
            }}
          >
            <div className="approval-search">
              {!member && <Search size={16} aria-hidden="true" />}
              <SearchInput
                aria-label={msg("搜索编号或角色")}
                maxLength={200}
                clearable={!!params.get("q")}
                onClear={() => { setSearch(""); change("q", ""); }}
                placeholder={member ? msg("编号或角色") : msg("搜索编号或角色")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <Button variant="ghost" type="submit" aria-label={msg("搜索")}>
                {member ? <Search size={16} aria-hidden="true" /> : msg("搜索")}
              </Button>
            </div>
            <SearchableSelect {...kind} />
            {!member && (
              <>
                <SearchableSelect {...corporation} />
                {mine}
                <SearchableSelect {...status} />
                {refresh}
                <details className="approval-more" open={moreOpen} onToggle={(event) => setMoreOpen(event.currentTarget.open)}>
                  <summary>{msg("更多筛选")}</summary>
                  <div>
                    <label>
                      {msg("起始日期（UTC）")}
                      <FormInput
                        type="date"
                        value={params.get("from")?.slice(0, 10) || ""}
                        onChange={(e) =>
                          change(
                            "from",
                            e.target.value ? `${e.target.value}T00:00:00Z` : "",
                          )
                        }
                      />
                    </label>
                    <label>
                      {msg("截止日期（UTC，不含）")}
                      <FormInput
                        type="date"
                        value={params.get("until")?.slice(0, 10) || ""}
                        onChange={(e) =>
                          change(
                            "until",
                            e.target.value ? `${e.target.value}T00:00:00Z` : "",
                          )
                        }
                      />
                    </label>
                    <SearchableSelect {...applicant} />
                    {applicantHint}
                    <Button variant="outline" type="button" onClick={() => resetFilters(true)}>
                      {msg("重置筛选")}
                    </Button>
                  </div>
                </details>
              </>
            )}
          </form>
          {unavailable.length > 0 && (
            <p role="alert">
              {msg(
                "部分来源不可用，计数不完整：{0}",
                unavailable
                  .map((v) =>
                    v === "welfare"
                      ? msg("军团福利")
                      : v === "exchange"
                        ? msg("奖励兑换")
                        : v === "loan"
                          ? msg("贷款")
                          : v,
                  )
                  .join("、"),
              )}
              <Button
                variant="outline"
                onClick={() => {
                  void q.refetch();
                  void context.refetch();
                }}
              >
                {msg("重试")}
              </Button>
            </p>
          )}
          {staleSources.length > 0 && unavailable.length === 0 && (
            <p role="status" className="approval-sync-status">
              {msg("部分来源正在同步，列表可能暂时落后：{0}", staleSources.join("、"))}
              <Button
                variant="outline"
                onClick={() => void q.refetch()}
              >
                {msg("刷新")}
              </Button>
            </p>
          )}
          {batchError && (
            <p role="alert">
              {msg("无法核对当前批次，请重试")}
              <Button onClick={() => {
                if (access.isError) void access.refetch();
                else void client.invalidateQueries({ queryKey: ["welfare", "settlements", user] });
              }}>{msg("重试")}</Button>
            </p>
          )}
          {q.isError ? (
            <p role="alert">
              {q.error.message}
              <Button onClick={() => void q.refetch()}>{msg("重试")}</Button>
            </p>
          ) : blockHandoff && batchError ? null : !q.data || blockHandoff ? (
            <p role="status">{msg("正在读取")}</p>
          ) : (
            <>
              {tab === "fulfillment" && administer && (
                <>
                  <div className="approval-batch-toolbar">
                    <FormChoice
                      className="approval-checkbox"
                      type="checkbox"
                      checked={allSelected}
                      indeterminate={selectedItems.length > 0 && !allSelected}
                      onChange={(isChecked) =>
                        setSelected(
                          isChecked
                            ? new Set(batchItems.map((v) => `${v.source}:${v.id}`))
                            : new Set(),
                        )
                      }
                      disabled={!batchItems.length || settling}
                    >
                      {msg("全选同组")}
                    </FormChoice>
                    <span className="approval-batch-count">{msg("已选 {0} 项", String(selectedItems.length))}</span>
                    <Button disabled={!selectedItems.length || settling} onClick={() => void submitSettlement()}>
                      <Layers3 size={16} aria-hidden="true" />
                      {settling ? msg("提交中") : msg("批量结算")}
                    </Button>
                  </div>
                </>
              )}
              <div className="approval-table-wrap">
                <ApprovalRows
                  member={member}
                  user={user}
                  tab={tab}
                  canSettle={administer}
                  sort={sort}
                  items={q.data.items}
                  batches={visibleBatches}
                  standalone={standalone}
                  selectable={selectable}
                  selected={selected}
                  selectedAccount={selectedAccount}
                  settling={settling}
                  onSort={(value) => change("sort", value)}
                  onCheck={(key, checked) => setSelected(current => {
                    const next = new Set(current);
                    if (checked) next.add(key);
                    else next.delete(key);
                    return next;
                  })}
                  open={item => {
                    preloadDetail(item.source);
                    const next = new URLSearchParams(params);
                    next.delete("batch");
                    next.set("source", item.source);
                    next.set("id", item.id);
                    setParams(next);
                  }}
                  openBatch={openBatch}
                />
              {!(tab === "fulfillment" && administer ? standalone.length : q.data.items.length) && !visibleBatches.length && (
                <div className="approval-empty">
                  <ClipboardCheck size={28} />
                  <p>{msg("暂无符合条件的记录")}</p>
                </div>
              )}
              </div>
            </>
          )}
          {(params.has("cursor") || q.data?.next_cursor) && (
            <div className="approval-pagination">
              <Button
                variant="outline"
                disabled={!params.has("cursor")}
                onClick={() => change("cursor", "")}
              >
                {msg("返回首页")}
              </Button>
              <Button
                variant="outline"
                disabled={!q.data?.next_cursor || unavailable.length > 0}
                onClick={() => change("cursor", q.data!.next_cursor)}
              >
                {msg("下一页")}
              </Button>
            </div>
          )}
        </div>
      </div>
      {waitingForSource && (
        <Modal className="rv-loading" title={msg("审批详情")} close={close}>
          {cancellation.isError ? (
            <p role="alert">
              {cancellation.error.message}
              <Button onClick={() => void cancellation.refetch()}>{msg("重试")}</Button>
            </p>
          ) : <p role="status">{msg("正在读取")}</p>}
        </Modal>
      )}
      {!batchID && source && sourceID && !(directKey && blockHandoff) && !waitingForSource && (
        <Suspense
          fallback={
            <p role="status">{msg("正在读取")}</p>
          }
        >
          <Detail
            key={`${source}:${sourceID}`}
            source={source}
            id={sourceID}
            mergedCancellation={reviewingCancellation}
            entries={tab === "fulfillment" && administer ? standalone : q.data?.items ?? []}
            select={(row) => {
              const next = new URLSearchParams(params);
              next.delete("batch");
              next.set("source", row.source);
              next.set("id", row.id);
              setParams(next, { replace: true });
            }}
            user={user}
            csrf={csrf}
            close={close}
            done={done}
          />
        </Suspense>
      )}
      {batchID && (
        <SettlementDetail
          key={batchID}
          id={batchID}
          listedBatch={directBatch?.id === batchID ? directBatch : shown.get(batchID)}
          items={q.data?.items ?? []}
          user={user}
          close={close}
          retry={async (batchID) => {
            try {
              await settlement.retry(batchID, csrf);
              toast.success(msg("已加入重试队列"));
              refreshSettlements();
            } catch (e) {
              toast.error(e instanceof Error ? e.message : msg("重试失败，请重试"));
            }
          }}
        />
      )}
    </div>
  );
}
function Detail({
  source,
  id,
  mergedCancellation,
  entries,
  select,
  user,
  csrf,
  close,
  done,
}: {
  source: string;
  id: string;
  mergedCancellation: boolean;
  entries: QueueItem[];
  select: (row: QueueItem) => void;
  user: string;
  csrf: string;
  close: () => void;
  done: () => void;
}) {
  const initialItem = entries.find(row => row.source === source && row.id === id);
  const q = useQuery({
    queryKey: ["approval", "detail", user, source, id],
    queryFn: ({ signal }) => getItem(source, id, signal),
    placeholderData: initialItem?.state === "cancel_requested" ? undefined : initialItem,
    staleTime: mergedCancellation ? 15000 : 0,
    refetchOnMount: mergedCancellation ? true : "always",
    refetchInterval: 30000,
  });
  if (q.isError || !q.data)
    return (
      <Modal className="rv-loading" title={msg("审批详情")} close={close}>
        {q.isError ? (
          <p role="alert">
            {q.error.message}
            <Button onClick={() => void q.refetch()}>{msg("重试")}</Button>
          </p>
        ) : (
          <p role="status">{msg("正在读取")}</p>
        )}
      </Modal>
    );
  const Renderer = approvalDetailRegistry[q.data.detail_kind || q.data.source] || GenericDetail;
  // A batch may take ownership without changing the original case version.
  // The merged cancellation branch was already checked by the parent query.
  const waitingForDetail = q.isPlaceholderData || (!mergedCancellation && !q.isFetchedAfterMount);
  // A summary row is not authority to load a borrower's private loan details.
  if (source === "loan" || q.data.detail_kind === "loan" || q.data.source === "loan") {
    const authorized = user && source === "loan" && q.data.source === source &&
      q.data.id === id && q.data.account_id && !q.data.stale &&
      q.data.source_status !== "stale" && q.data.source_status !== "unavailable";
    if (waitingForDetail || !authorized) return (
      <Modal className="rv-loading" title={msg("审批详情")} close={close}>
        {waitingForDetail ? <p role="status">{msg("正在读取")}</p> :
          <div role="alert">{msg("贷款状态或权限已变更，请刷新核对。")}
            <Button disabled={q.isFetching} onClick={() => void q.refetch()}>{msg("刷新核对")}</Button>
          </div>}
      </Modal>
    );
  }
  const item = waitingForDetail || !canHandle(q.data, user)
    ? { ...q.data, actions: [], stale: waitingForDetail || q.data.stale }
    : mergedCancellation
      ? { ...q.data, actions: q.data.actions.filter(a => a !== "approve_cancel" && a !== "cancelled") }
      : q.data;
  const group = entries.filter(row => row.source === source && row.kind === item.kind && row.state === item.state);
  const position = group.findIndex(row => row.id === id);
  const applicant = item.applicant?.trim() || initialItem?.applicant?.trim();
  const submittedAt = item.payload && "created_at" in item.payload && typeof item.payload.created_at === "string"
    ? item.payload.created_at : undefined;
  return (
    <ReviewContext.Provider value={{
      number: item.id,
      kind: typeLabel(item),
      status: statusLabel(item),
      state: item.state,
      applicant,
      recipient: item.recipient?.trim() || initialItem?.recipient?.trim() || undefined,
      submittedAt,
      position,
      total: group.length,
      verifyHandoff: async () => {
        // A batch can claim this case without advancing its version.
        if (!item.actions.includes("handoff") || q.fetchStatus !== "idle") return false;
        const result = await q.refetch({ cancelRefetch: false });
        if (!result.isSuccess || result.fetchStatus !== "idle") return false;
        const latest = result.data;
        return canHandle(latest, user) && latest.actions.includes("handoff") &&
          latest.source === source && latest.id === id && latest.version === item.version &&
          latest.account_id === item.account_id && latest.reference === item.reference &&
          latest.corporation_id === item.corporation_id && latest.kind === item.kind &&
          latest.status === item.status && latest.state === item.state && latest.recipient === item.recipient &&
          latest.amount_minor === item.amount_minor;
      },
      step: offset => {
        const next = group[position + offset];
        if (position >= 0 && next) select(next);
      },
    }}>
      <Renderer item={item} user={user} csrf={csrf} close={close} done={done} />
    </ReviewContext.Provider>
  );
}

type ApprovalDetailProps = {
  item: QueueItem;
  user: string;
  csrf: string;
  close: () => void;
  done: () => void;
};
type ApprovalDetailRenderer = ComponentType<ApprovalDetailProps>;

// The central page resolves a source through this registry. Adding a future
// source only registers its detail renderer; list fetching, pagination and
// error handling remain source agnostic.
const approvalDetailRegistry: Record<string, ApprovalDetailRenderer> = {
  welfare: ({ item, user, csrf, close, done }) => (
    <WelfareDetail
      item={item.payload as welfare.Case}
      cancellationActions={item.actions}
      user={user}
      csrf={csrf}
      close={close}
      done={done}
    />
  ),
  loan: ({ item, user, csrf, close, done }) => (
    <LoanDetail key={[user, item.id, item.version, item.state].join(":")} item={item} user={user} csrf={csrf} close={close} done={done} />
  ),
  exchange: ({ item, user, csrf, close, done }) => (
    <ApprovalOrder item={item} canHandle={canHandle(item, user)} status={statusLabel(item)} user={user} csrf={csrf} close={close} done={done} />
  ),
};

function GenericDetail({ item, close }: ApprovalDetailProps) {
  return (
    <ReviewDialog title={msg("审批详情")} close={close} recipient={item.recipient?.trim() || "—"}>
      <div className="review-detail">
        <div className="review-detail-heading">
          <div><strong>{item.title || typeLabel(item)}</strong><span>{item.reference || item.id}</span></div>
        </div>
        <dl className="review-detail-facts">
          <div><dt>{msg("类型")}</dt><dd>{typeLabel(item)}</dd></div>
        </dl>
      </div>
    </ReviewDialog>
  );
}

function LoanDetail({
  item,
  user,
  csrf,
  close,
  done,
}: ApprovalDetailProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [riskAck, setRiskAck] = useState("");
  const [revert, setRevert] = useState(false);
  const [revertNote, setRevertNote] = useState("");
  const [confirmedNotDisbursed, setConfirmedNotDisbursed] = useState(false);
  const client = useQueryClient();
  const detail = useQuery({
    queryKey: ["loan", "review-detail", user, item.id, item.version],
    queryFn: ({ signal }) => loan.detail(item.id, signal), retry: false, staleTime: 0,
  });
  const snapshot = item.payload as unknown as loan.Case;
  const current = detail.data?.case;
  const agrees = detail.isSuccess && current?.id === item.id && current.state === item.state &&
    Number.isSafeInteger(current.version) && current.version > 0 && String(current.version) === item.version &&
    current.borrower_account_id === item.account_id && current.public_id === item.reference &&
    current.borrower_character_id === snapshot.borrower_character_id;
  const refresh = async () => {
    if (busy || detail.isFetching) return;
    setBusy(true);
    try {
      await Promise.all([
        detail.refetch(),
        client.invalidateQueries({ queryKey: ["approval", "detail", user, "loan", item.id] }),
        client.invalidateQueries({ queryKey: ["approval", "queue", user] }),
      ]);
    } finally { setBusy(false); }
  };
  if (!agrees || !detail.isFetchedAfterMount) return (
    <Modal className="rv-loading" title={msg("贷款审批详情")} close={close}>
      {detail.isPending || !detail.isFetchedAfterMount ? <p role="status">{msg("正在读取")}</p> :
        <div role="alert">
          <p>{detail.isError ? msg("贷款详情读取失败") : msg("审批与借款记录不一致，请刷新核对。")}</p>
          <Button disabled={busy || detail.isFetching} onClick={() => void refresh()}>{msg("刷新核对")}</Button>
        </div>}
    </Modal>
  );
  const payload = current;
  const reviewNote = "review_note" in payload && typeof payload.review_note === "string"
    ? payload.review_note.trim() : "";
  const risk = detail.data.repayment_risk;
  const authorized = canHandle(item, user) && !!csrf;
  const canRevert = authorized && ["approved", "rejected"].includes(item.state) && item.actions.includes("revert_review");
  const canApprove = authorized && item.state === "submitted" && item.actions.includes("approve");
  const canReject = authorized && item.state === "submitted" && item.actions.includes("reject");
  const pendingDelivery = detail.data.collateral_requests?.some(r => r.state === "awaiting_delivery");
  const pendingReview = detail.data.collateral.some(c => c.state === "proposed");
  const revertDecision = async () => {
    if (!canRevert || busy || detail.isFetching || !revertNote.trim()) return;
    setBusy(true);
    setMessage("");
    try {
      await loan.revertReview(csrf, item.id, {version: Number(item.version), note: revertNote, confirmed_not_disbursed: confirmedNotDisbursed});
      done();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : msg("贷款审核失败"));
    } finally { setBusy(false); }
  };
  const decide = async (state: "approved" | "rejected") => {
    if (busy || detail.isFetching || (state === "approved" ? !canApprove : !canReject)) return;
    setBusy(true);
    setMessage("");
    try {
      await loan.review(csrf, item.id, { state, version: Number(item.version), ...(state === "approved" && risk?.token && riskAck === risk.token ? { risk_acknowledgement: risk.token } : {}) });
      done();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : msg("贷款审核失败"));
      setRiskAck("");
      void detail.refetch();
    } finally {
      setBusy(false);
    }
  };
  return (
    <ReviewDialog
      busy={busy}
      decision={revert && canRevert}
      section="loan"
      split={!revert || !canRevert}
      title={revert && canRevert ? msg("回退审批") : msg("贷款审批详情")}
      close={close}
      recipient={detail.data?.borrower_character_name || item.recipient || payload.borrower_character_id || "—"}
      className="approval-loan-detail"
      footer={(canRevert || canApprove || canReject) && (
        <div className="approval-modal-actions">
          {canRevert ? (
            <>
              {revert && (
                <Button variant="outline" disabled={busy} onClick={() => {
                  setRevert(false);
                  setConfirmedNotDisbursed(false);
                  setRevertNote("");
                  setMessage("");
                }}>{msg("取消")}</Button>
              )}
              <Button
                variant={revert ? "destructive" : "outline"}
                disabled={busy || detail.isFetching || revert && (!revertNote.trim() || item.state === "approved" && !confirmedNotDisbursed)}
                onClick={() => revert ? void revertDecision() : setRevert(true)}
              >{msg(revert ? "确认回退" : "回退审批")}</Button>
            </>
          ) : (
            <>
              {canReject && <Button variant="outline" data-action="reject" disabled={busy || detail.isFetching} onClick={() => void decide("rejected")}>{msg("驳回")}</Button>}
              {canApprove && <Button disabled={busy || detail.isFetching || !risk || risk.status === "unavailable" || risk.status !== "adequate" && (!risk.token || riskAck !== risk.token)} onClick={() => void decide("approved")}>{msg("批准")}</Button>}
            </>
          )}
        </div>
      )}
    >
      {revert && canRevert ? (
        <div className="review-detail">
        <div className="review-detail-heading">
          <div><strong>{payload.pool_name || item.title}</strong><span>{payload.public_id || item.reference}</span></div>
        </div>
        <dl className="review-detail-facts rv-loan-amounts">
          <div><dt>{msg("本金")}</dt><dd>{formatMinor(payload.principal_minor)} <small>ISK</small></dd></div>
          {Number.isSafeInteger(payload.interest_minor) && (
            <div><dt>{msg("利息")}</dt><dd>{formatMinor(payload.interest_minor)} <small>ISK</small></dd></div>
          )}
          <div className="is-award">
            <dt>{payload.requested_due_at && !payload.first_due_at ? msg("预计总应还") : msg("总应还")}</dt>
            <dd>{formatMinor(payload.total_due_minor)} <small>ISK</small></dd>
          </div>
        </dl>
      {revert && <div className="approval-risk"><label>{msg("回退原因")}<FormTextArea value={revertNote} onChange={e => setRevertNote(e.target.value)} required /></label>{item.state === "approved" && <FormChoice type="checkbox" checked={confirmedNotDisbursed} onChange={(isChecked) => setConfirmedNotDisbursed(isChecked)}>{msg("已在游戏中核对：未放款，且相关合同已撤销")}</FormChoice>}</div>}
      {message && <p role="alert">{message}</p>}
        </div>
      ) : (
        <ReviewSplit
          summary={<>
        <div className="review-detail-heading">
          <div><strong>{payload.pool_name || item.title}</strong><span>{payload.public_id || item.reference}</span></div>
        </div>
        <dl className="review-detail-facts rv-loan-amounts">
          <div><dt>{msg("本金")}</dt><dd>{formatMinor(payload.principal_minor)} <small>ISK</small></dd></div>
          {Number.isSafeInteger(payload.interest_minor) && (
            <div><dt>{msg("利息")}</dt><dd>{formatMinor(payload.interest_minor)} <small>ISK</small></dd></div>
          )}
          <div className="is-award">
            <dt>{payload.requested_due_at && !payload.first_due_at ? msg("预计总应还") : msg("总应还")}</dt>
            <dd>{formatMinor(payload.total_due_minor)} <small>ISK</small></dd>
          </div>
        </dl>
      {canApprove && (risk?.status === "unavailable" || !risk ? <p role="alert">{msg("信用评估暂不可用，请等待更新后审批。")}</p> : risk.status !== "adequate" && <div className="approval-risk" role="status"><p>{risk.status === "insufficient" ? msg("预计还款能力不足，请核对风险后决定。") : msg("还款能力数据不足，请核对风险后决定。")}</p>{risk.status === "insufficient" && <><p>{msg("截至第 {0} 天预计应还：{1}", risk.days, formatMinor(risk.total_due_minor))}</p><p>{msg("预计还款能力：{0}", formatMinor(risk.estimated_capacity_minor))}</p></>}<FormChoice type="checkbox" checked={!!risk.token && riskAck === risk.token} onChange={(isChecked) => setRiskAck(isChecked ? risk.token ?? "" : "")}> {msg("已了解还款风险")}</FormChoice></div>)}
            {message && <p role="alert">{message}</p>}
          </>}
          history={[
            { label: msg("提交申请"), at: payload.created_at },
            ...(reviewNote ? [{
              label: msg("审批意见"),
              detail: <ReviewNote label={msg("审批意见")} value={reviewNote} />,
            }] : []),
            { label: statusLabel(item) },
          ]}
          tabs={[
            { id: "terms", icon: ClipboardCheck, label: msg("还款安排"), content: (
              <div className="review-detail">
                {payload.state === "approved" && (pendingDelivery || pendingReview) ?
                  <p role="status">{pendingDelivery ? msg("待交付抵押物") : msg("待审核抵押物")}</p> :
                  authorized && <LoanPayment detail={detail.data} user={user} csrf={csrf} busy={busy || detail.isFetching}
                    onBusyChange={setBusy} done={done} />}
                <RepaymentSummary item={payload} review />
                <InstallmentList rows={detail.data.installments} fixedDate={!!payload.requested_due_at} />
              </div>
            ) },
            ...(detail.data?.security || detail.data?.guarantees?.length || detail.data?.collateral?.length ? [{
              id: "security", icon: Layers3, label: msg("担保与抵押"), content: (
                <>
                  {detail.data.security && <>
                    <div className="rv-line">{msg("所需担保")}<strong>{formatMinor(detail.data.security.required_minor)} ISK</strong></div>
                    <div className="rv-line">{msg("已覆盖")}<strong>{formatMinor(detail.data.security.effective_minor)} ISK</strong></div>
                  </>}
                  {detail.data.guarantees?.map(g => (
                    <div key={g.id} className="rv-line">
                      <span>{msg("担保人")} · {g.guarantor_character_name || g.guarantor_character_id || "—"}</span>
                      <strong>{formatMinor(g.amount_minor)} ISK</strong>
                    </div>
                  ))}
                  {detail.data.collateral?.map(c => (
                    <div key={c.id} className="rv-line">
                      <span>{msg("抵押合同")} #{c.contract_id}</span>
                      <strong>{formatMinor(c.covered_minor)} ISK</strong>
                    </div>
                  ))}
                </>
              ),
            }] : []),
          ]}
        />
      )}
    </ReviewDialog>
  );
}
function WelfareDetail({
  item,
  cancellationActions,
  user,
  csrf,
  close,
  done,
}: {
  item: welfare.Case;
  cancellationActions: string[];
  user: string;
  csrf: string;
  close: () => void;
  done: () => void;
}) {
  const q = useQuery({
    queryKey: ["welfare", "context", user, item.corporation_id],
    queryFn: ({ signal }) => welfare.context(item.corporation_id, signal),
    refetchInterval: 30000,
  });
  if (!q.data || q.isError)
    return (
      <Modal className="rv-loading" title={msg("审批详情")} close={close}>
        {q.isError ? (
          <p role="alert">
            {q.error.message}
            <Button onClick={() => void q.refetch()}>{msg("重试")}</Button>
          </p>
        ) : (
          <p role="status">{msg("正在读取")}</p>
        )}
      </Modal>
    );
  return (
    <CaseView
      item={item}
      initialItem={item}
      cancellationActions={cancellationActions}
      user={user}
      csrf={csrf}
      manage={
        !!q.data.corporations.find((c) => c.id === item.corporation_id)?.can_manage ||
        (welfare.activeLossKinds.includes(item.kind) && !!q.data.corporations.find((c) => c.id === item.corporation_id)?.can_compensate)
      }
      admin={q.data.administrator}
      personalActions={false}
      approvalEntry="center"
      corporationName={q.data.corporations.find(c => c.id === item.corporation_id)?.name}
      policy={q.data.policies.find((p) => p.kind === item.kind)}
      close={close}
      done={done}
    />
  );
}

type ApprovalCells = {
  key: string;
  batch?: boolean;
  routine?: boolean;
  select?: ReactNode;
  title: ReactNode;
  applicant: ReactNode;
  project: ReactNode;
  amount: ReactNode;
  status: ReactNode;
  time: ReactNode;
  open: ReactNode;
};

function ApprovalRows({
  member,
  user,
  tab,
  canSettle,
  sort,
  items,
  batches,
  standalone,
  selectable,
  selected,
  selectedAccount,
  settling,
  onSort,
  onCheck,
  open,
  openBatch,
}: {
  member: boolean;
  user: string;
  tab: string;
  canSettle: boolean;
  sort: string;
  items: QueueItem[];
  batches: settlement.SettlementBatch[];
  standalone: QueueItem[];
  selectable: QueueItem[];
  selected: Set<string>;
  selectedAccount: string;
  settling: boolean;
  onSort: (value: string) => void;
  onCheck: (key: string, checked: boolean) => void;
  open: (item: QueueItem) => void;
  openBatch: (id: string) => void;
}) {
  const fulfillment = tab === "fulfillment" && canSettle;
  const order = (key: string): SortDirection | undefined =>
    sort === key + "_asc"
      ? "ascending"
      : sort === key + "_desc"
        ? "descending"
        : undefined;
  const sortButton = (key: "id" | "time", compact = false) => {
    const active = order(key);
    return (
      <SortButton
        column={key}
        compact={compact}
        label={
          key === "time"
            ? tab === "history" ? msg("处理时间") : member ? msg("提交时间") : msg("申请时间")
            : member ? msg("申请内容") : msg("类型与编号")
        }
        hint={msg("切换排序")}
        className="approval-sort-button"
        order={active}
        onClick={() => onSort(key + (active === "ascending" ? "_desc" : "_asc"))}
      />
    );
  };
  const columns: GridColumn<ApprovalCells>[] = [];
  if (fulfillment)
    columns.push({
      id: "select",
      label: <span className="sr-only">{msg("选择")}</span>,
      className: "approval-select-cell",
      cell: (r) => r.select,
    });
  columns.push(
    {
      id: "subject",
      label: sortButton("id"),
      sort: order("id"),
      className: member ? "approval-title" : undefined,
      cell: (r) => r.title,
    },
    { id: "applicant", label: msg("申请人"), className: "approval-applicant", cell: (r) => r.applicant },
  );
  if (!member)
    columns.push({
      id: "project",
      label: msg("项目或舰船"),
      className: "approval-title",
      cell: (r) => r.project,
    });
  const timeColumn: GridColumn<ApprovalCells> = {
    id: "time", label: sortButton("time"), className: "approval-time", sort: order("time"), cell: (r) => r.time,
  };
  const statusColumn: GridColumn<ApprovalCells> = {
    id: "status", label: msg("状态"), className: "approval-state", align: member ? "center" : undefined, cell: (r) => r.status,
  };
  columns.push(
    {
      id: "amount",
      label: member ? msg("金额 / 物品") : msg("金额与物品"),
      className: "approval-amount",
      align: member ? "right" : undefined,
      cell: (r) => r.amount,
    },
    ...(member ? [timeColumn, statusColumn] : [statusColumn, timeColumn]),
    {
      id: "open",
      className: "approval-action",
      label: member ? msg("操作") : <span className="sr-only">{msg("查看")}</span>,
      align: member ? "right" : undefined,
      cell: (r) => r.open,
    },
  );

  // Batch evidence and ordinary items share the same column order. The query
  // still owns ordering, eligibility and the source records hidden by a batch.
  const rows = batches.map((batch) =>
    SettlementTableRow({
      member,
      batch,
      selectable: fulfillment,
      mainAccount: settlementApplicant(batch, items) || "—",
      onOpen: () => openBatch(batch.id),
    }),
  );
  const eligible = new Set(selectable);
  for (const item of fulfillment ? standalone : items) {
    const key = `${item.source}:${item.id}`;
    const type = typeLabel(item);
    const show = () => open(item);
    const applicant = item.applicant?.trim() || "—";
    const historyAction = tab === "history" && item.action
      ? ["revert_review", "revert_approval", "revert_cancel_review"].includes(item.action) ? msg("回退审批") : actionLabels[item.action] || msg("已处理")
      : "";
    const canReview = tab === "pending" && canHandle(item, user) && item.actions.some(a =>
      item.source === "exchange"
        ? item.state === "cancel_requested" && (a === "pending" || a === "cancelled")
        : ["approve", "reject", "information", "external", "approve_cancel", "reject_cancel"].includes(a));
    rows.push({
      key,
      routine: tab === "pending" && item.state === "submitted",
      select: fulfillment && eligible.has(item) && (
        <FormChoice
          className="approval-row-check mn-row-choice"
          type="checkbox"
          checked={selected.has(key)}
          aria-label={msg("选择 {0} #{1}", type, item.id)}
          disabled={
            settling ||
            (!!selectedAccount && item.account_id !== selectedAccount)
          }
          onChange={(isChecked) => onCheck(key, isChecked)}
        />
      ),
      title: member ? (
        <RequestTitle
          item={item}
          type={item.source === "loan" ? msg("贷款申请") : item.kind === "solo" ? msg("PVP 补损") : type}
          id={item.id}
          subject={item.title === type ? "" : item.title}
          open={show}
        />
      ) : (
        <>
          <strong>{type}</strong>
          <small>#{item.id}</small>
        </>
      ),
      applicant: <strong title={applicant}>{applicant}</strong>,
      project: item.title || type,
      amount: <ApprovalValue item={item} member={member} />,
      status: member ? (
        <RequestStatus
          label={statusLabel(item)}
          extra={historyAction}
          tone={tab === "exceptions" || ["rejected", "defaulted"].includes(item.state) ? "rose"
            : ["cancelled", "withdrawn"].includes(item.state) ? "plain"
            : tab === "history" ? "mint" : tab === "fulfillment" ? "blue" : "gold"}
        />
      ) : (
        <>
          <span
            className={`approval-status ${tab === "exceptions" ? "exception" : ""}`}
          >
            {statusLabel(item)}
          </span>
          {historyAction && <small>{historyAction}</small>}
        </>
      ),
      time: member ? <RequestTime value={item.time} /> : <time dateTime={item.time}>{date(item.time)}</time>,
      open: member ? (
        <RequestAction
          label={canReview ? `${msg("审批")} ${type} #${item.id}` : msg("查看 {0} #{1}", type, item.id)}
          open={show}
          preload={() => preloadDetail(item.source)}
        >
          {canReview ? msg("审批") : msg("查看")}
        </RequestAction>
      ) : (
        <IconAction
          data-grid-action="more"
          label={msg("查看 {0} #{1}", type, item.id)}
          onPointerEnter={() => preloadDetail(item.source)}
          onFocus={() => preloadDetail(item.source)}
          onClick={show}
        >
          <ChevronRight size={18} />
        </IconAction>
      ),
    });
  }

  return (
    <RecordGrid
      label={msg("审批中心")}
      className="approval-table"
      columns={columns}
      rows={rows}
      rowKey={(r) => r.key}
      rowClassName={(r) => (r.batch ? "approval-batch-table-row" : "")}
      minWidth={821}
      mobileHeader={
        <div className="mn-grid-sorts" role="group" aria-label={msg("排序")}>
          {sortButton("id", true)}
          {sortButton("time", true)}
        </div>
      }
      mobileRow={(r) => (
        <div className="op-approval-row" data-select={fulfillment} data-routine={!!r.routine}>
          {fulfillment && <div className="op-check">{r.select}</div>}
          <div className="op-subject">{r.title}</div>
          <div className="op-applicant">{r.applicant}</div>
          <div className="op-amount">{r.amount}</div>
          <div className="op-status">{r.status}</div>
          <div className="op-time">{r.time}</div>
        </div>
      )}
    />
  );
}

function SettlementTableRow({
  member,
  batch,
  selectable,
  mainAccount,
  onOpen,
}: {
  member?: boolean;
  batch: settlement.SettlementBatch;
  selectable: boolean;
  mainAccount: string;
  onOpen: () => void;
}): ApprovalCells {
  const amount = batch.isk_minor > 0 ? formatMinor(batch.isk_minor) : "";
  const glyph = (
    <span className="approval-batch-glyph" title={msg("批量结算")}>
      <Layers3 size={16} aria-hidden="true" />
    </span>
  );
  const count = msg("{0} 条审批记录", String(batch.total_count));
  const items = batch.items.length ? msg("物品 {0} 类", String(batch.items.length)) : "";
  const progressText = `${batch.completed_count}/${batch.total_count}` +
    (batch.failed_count ? " · " + msg("失败 {0} 项", String(batch.failed_count)) : "");
  return {
    key: "batch:" + batch.id,
    batch: true,
    select: selectable && !member && glyph,
    title: member ? (
      <RequestTitle type={msg("批量结算")} id={batch.id} subject={count} open={onOpen} />
    ) : (
      <>
        {!selectable && glyph}
        <strong>{msg("批量结算")}</strong>
        <small>#{batch.id}</small>
      </>
    ),
    applicant: <strong title={mainAccount}>{mainAccount}</strong>,
    project: count,
    amount: member ? (
      <RequestValue cash={batch.isk_minor} parts={[amount ? amount + " ISK" : "", items]} />
    ) : (
      <div className="approval-value">
        {amount && <strong>{amount} ISK</strong>}
        {batch.items.length > 0 && (
          <small className={!amount ? "approval-physical-primary" : undefined}>
            {items}
          </small>
        )}
        {!amount && batch.items.length === 0 && "—"}
      </div>
    ),
    status: member ? (
      <RequestStatus
        label={settlementStatusLabel(batch)}
        extra={progressText}
        tone={batch.failed_count || batch.state === "failed" ? "rose" : batch.state === "completed" ? "mint" : "blue"}
      />
    ) : (
      <>
        <span className="approval-status">{settlementStatusLabel(batch)}</span>
        <small>{progressText}</small>
      </>
    ),
    time: member ? <RequestTime value={batch.created_at} /> : <time dateTime={batch.created_at}>{date(batch.created_at)}</time>,
    open: member ? (
      <RequestAction label={msg("查看批量结算")} open={onOpen}>{msg("查看")}</RequestAction>
    ) : (
      <IconAction data-grid-action="more" label={msg("查看批量结算")} onClick={onOpen}>
        <ChevronRight size={18} />
      </IconAction>
    ),
  };
}

function BatchCopyField({ label, value, disabled, beforeCopy }: {
  label: string;
  value: string;
  disabled: boolean;
  beforeCopy?: () => Promise<boolean>;
}) {
  const toast = useToast();
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <div className="approval-batch-copy-field">
      <label>
        {label}
        <FormInput readOnly value={value} disabled={disabled} onFocus={(e) => e.currentTarget.select()} />
      </label>
      {beforeCopy && <Button
        variant="outline"
        aria-label={msg("复制 {0}", label)}
        title={msg("复制 {0}", label)}
        disabled={disabled || !value}
        onClick={async (event) => {
          const button = event.currentTarget;
          const current = await beforeCopy();
          if (!button.isConnected || button.closest("[hidden], [inert]")) return;
          if (!current) {
            toast.error(msg("合同信息已变化，请重新核对"));
            return;
          }
          try {
            await navigator.clipboard.writeText(value);
            setStatus("copied");
            toast.success(msg("已复制"));
          } catch {
            setStatus("failed");
          }
        }}
      >
        {status === "copied" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
      </Button>}
      {!disabled && status === "failed" && <small role="alert">{msg("复制失败，请手动复制")}</small>}
    </div>
  );
}

function SettlementFields({ view, busy, refresh }: {
  view: settlement.SettlementView;
  busy: boolean;
  refresh: () => Promise<settlement.SettlementView | undefined>;
}) {
  const [checked, setChecked] = useState(false);
  const { batch, duplicate_check: check } = view;
  const policy = copyPolicy(view);
  const allowed = policy === "ready" || (policy === "confirm" && checked);
  const controls = {
    disabled: busy || !allowed,
    beforeCopy: policy === "blocked" ? undefined : async () => {
      if (busy || !allowed) return false;
      const latest = await refresh();
      return !!latest && handoffKey(latest) === handoffKey(view);
    },
  };
  return (
    <>
      {(policy === "confirm" || check?.state === "source_conflict" || !!check?.candidates.length) && (
        <SettlementWarning
          check={check} busy={busy} refresh={() => void refresh()}
          confirmable={policy === "confirm"} checked={checked} onChange={setChecked}
        />
      )}
      <div className="approval-settlement-copy-grid">
        <BatchCopyField {...controls} label={msg("合同接收角色")} value={batch.recipient_names?.join(", ") || ""} />
        {batch.isk_minor > 0 && (
          <BatchCopyField {...controls} label={msg("支付金额 / ISK")} value={String(Math.floor(batch.isk_minor / 100))} />
        )}
        <BatchCopyField {...controls} label={msg("合同结算 ID")} value={settlementContractTitle(batch.settlement_reference || "")} />
      </div>
    </>
  );
}

function SettlementDetail({
  id,
  listedBatch,
  items,
  user,
  close,
  retry,
}: {
  id: string;
  listedBatch?: settlement.SettlementBatch;
  items: QueueItem[];
  user: string;
  close: () => void;
  retry: (id: string) => Promise<void>;
}) {
  const [retrying, setRetrying] = useState(false);
  const q = useQuery({
    queryKey: ["welfare", "settlement", user, id],
    queryFn: async ({ signal }) => {
      const result = await settlement.detail(id, signal);
      if (result.batch.id !== id) throw new Error(msg("无法核对当前批次，请重试"));
      return result;
    },
    gcTime: 0,
    refetchInterval: 10000,
  });
  if (q.isError || !q.data) {
    return (
      <Modal className="rv-loading" title={msg("批量结算")} close={close} size="compact">
        {q.isError ? (
          <p role="alert">
            {q.error.message}
            <Button onClick={() => void q.refetch()}>{msg("重试")}</Button>
          </p>
        ) : (
          <p role="status">{msg("正在读取")}</p>
        )}
      </Modal>
    );
  }
  const batch = q.data.batch;
  // Older per-item verification batches have no single account or payee.
  const canOperate = !!user && batch.account_id !== user &&
    (!batch.settlement_reference || !!batch.account_id?.trim());
  return (
    <ReviewDialog
      title={msg("批量结算")}
      section="settlement"
      split
      close={close}
      className="rv-settlement"
      record={{
        kind: msg("批量结算"), number: batch.id, state: batch.state, status: settlementStatusLabel(batch),
        applicant: settlementApplicant(batch, items) || (listedBatch && settlementApplicant(listedBatch, items)),
        submittedAt: batch.created_at,
      }}
      footer={canOperate && canRetrySettlement(q.data) && (
        <Button variant="outline" disabled={retrying || q.fetchStatus !== "idle"} onClick={async () => {
          setRetrying(true);
          try {
            await retry(batch.id);
            await q.refetch();
          } finally {
            setRetrying(false);
          }
        }}>{msg("重试")}</Button>
      )}
    >
      <ReviewSplit
        summary={<>
          <strong>{batch.settlement_reference || `#${batch.id}`}</strong>
          <dl className="review-detail-facts">
            <div><dt>{msg("审批记录")}</dt><dd>{batch.completed_count}/{batch.total_count}</dd></div>
            {batch.failed_count > 0 && <div className="rv-failed"><dt>{msg("失败")}</dt><dd>{batch.failed_count}</dd></div>}
            {batch.items.length > 0 && <div><dt>{msg("物品明细")}</dt><dd>{msg("物品 {0} 类", String(batch.items.length))}</dd></div>}
            {batch.isk_minor > 0 && <div className="is-award"><dt>{msg("支付金额")}</dt><dd>{formatMinor(batch.isk_minor)} <small>ISK</small></dd></div>}
          </dl>
          {batch.total_count > 0 && <progress className="rv-batch-progress" aria-label={msg("审批记录")} value={batch.completed_count} max={batch.total_count} />}
          {batch.note && <p>{batch.note}</p>}
        </>}
        history={[
          { label: msg("合并发放"), at: batch.created_at },
          { label: settlementStatusLabel(batch), at: batch.finished_at },
        ]}
        tabs={[
          { id: "contract", icon: ClipboardCheck, label: msg("发放合同"), content: (
            <div className="approval-settlement-detail">
              <div className="rv-line"><strong>{msg("合同状态")}</strong><span className="approval-status">{settlementStatusLabel(batch)}</span></div>
              {batch.state !== "completed" && batch.delivery_status === "waiting_contract" && batch.contract_check === "reauthorize" && (
                <p>{msg("请接收角色在「我的角色」中更新 EVE 授权。")}</p>
              )}
              {batch.contract_id && (!canOperate || (copyPolicy(q.data) === "blocked" && !q.data.duplicate_check?.candidates.some(c => c.contract_id === String(batch.contract_id)))) && (
                <div className="rv-line">{msg("游戏合同 ID")}<strong>{String(batch.contract_id)}</strong></div>
              )}
              {canOperate && batch.settlement_reference && !batch.contract_id && batch.state !== "completed" && !hasSettlementRecipient(batch) && (
                <p role="status">{msg("暂无可用角色")}</p>
              )}
              {canOperate && <SettlementFields
                key={handoffKey(q.data)} view={q.data} busy={retrying || q.fetchStatus !== "idle"}
                refresh={async () => {
                  const latest = await q.refetch({ cancelRefetch: false });
                  return latest.isSuccess && latest.fetchStatus === "idle" ? latest.data : undefined;
                }}
              />}
            </div>
          ) },
          ...(batch.items.length ? [{ id: "items", label: msg("发放清单"), icon: PackageCheck, content: (
            <ul className="approval-settlement-items">
              {batch.items.map((item) => (
                <li key={`${item.type_id}:${item.quantity}`}>
                  <EveImage kind="type" id={item.type_id} />
                  <span>{item.name || `#${item.type_id}`}</span>
                  <strong>× {item.quantity}</strong>
                </li>
              ))}
            </ul>
          ) }] : []),
          ...(q.data.items.length ? [{ id: "sources", label: msg("关联单据"), icon: Layers3, content: (
            <div>
              {q.data.items.map(row => (
                <div key={row.id} className="rv-line">
                  <span>{row.source === "exchange" ? msg("兑换") : msg("福利")} #{row.source_id}</span>
                  <strong>{msg(({ pending: "待处理", processing: "处理中", completed: "已完成", failed: "失败" })[row.state])}</strong>
                </div>
              ))}
            </div>
          ) }] : []),
        ]}
      />
    </ReviewDialog>
  );
}

const formatMinor = (value: number) =>
  (value / 100).toLocaleString(getLocale(), { maximumFractionDigits: 2 });

function ApprovalValue({ item, member }: { item: QueueItem; member: boolean }) {
  const lossAmount = lossQueueAmount(item);
  const rewards = queueRewardSummary(item);
  const welfarePayload = item.source === "welfare"
    ? item.payload as welfare.Case
    : null;
  const estimatedAward = (welfarePayload as (welfare.Case & { estimated_award_minor?: number }) | null)?.estimated_award_minor ??
    (welfarePayload?.detail?.purchase && welfarePayload.detail.rule ? capitalAmount(welfarePayload) : undefined);
  const capitalEstimate = Number.isSafeInteger(estimatedAward) && (estimatedAward ?? 0) > 0 &&
    ["supercarrier", "titan"].includes(item.kind) &&
    ["submitted", "information", "external"].includes(item.state)
      ? estimatedAward
      : null;
  const cash =
    item.unit.toLowerCase() === "isk"
      ? (capitalEstimate ?? lossAmount?.amount ?? item.amount_minor)
      : rewards.iskMinor;
  const coins =
    item.unit === "coin"
      ? item.amount_minor
      : rewards.coinsMinor;
  if (member && (cash > 0 || coins > 0 || rewards.physical)) {
    return (
      <RequestValue
        cash={cash}
        estimate={lossAmount?.label === "quote" ? msg("核价金额") : capitalEstimate !== null ? msg("预计补贴") : undefined}
        parts={[
          cash > 0 ? formatMinor(cash) + " ISK" : "",
          coins > 0 ? formatMinor(coins) + " " + msg("果壳币") : "",
          rewards.physical,
        ]}
      />
    );
  }
  return (
    <div className="approval-value">
      {cash > 0 && (
        <strong>
          {lossAmount?.label === "quote" ? `${msg("核价金额")} · ` : ""}
          {capitalEstimate !== null ? `${msg("预计补贴")} · ` : ""}
          {formatMinor(cash)} ISK
        </strong>
      )}
      {coins > 0 && (
        <span className={cash ? "approval-value-secondary" : "approval-value-primary"}>
          {formatMinor(coins)} {msg("果壳币")}
        </span>
      )}
      {rewards.physical && (
        <small className={!cash && !coins ? "approval-physical-primary" : ""}>
          {rewards.physical}
        </small>
      )}
      {!cash && !coins && !rewards.physical &&
        (lossAmount?.label === "pending"
          ? msg(item.kind === "solo" ? "待核价" : "审核时确定")
          : lossAmount?.label === "incomplete"
            ? msg("报价不完整")
            : lossAmount?.label === "unavailable"
              ? msg("核价失败")
              : "—")}
    </div>
  );
}
