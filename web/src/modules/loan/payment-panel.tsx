import { useContext, useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { FormSelect } from "@/components/ui/form-select";
import { ToastContext } from "@/components/ui/toast-context";
import { getLocale, msg } from "@/lib/i18n";
import { getContract, getContractOwners, getContracts, getItems, type Owner } from "@/modules/eve/contracts-api";
import { LoanWriteError, verifyPayment, type Character } from "./api";
import { matchPayment, paymentId, paymentKind, paymentLimit, type PaymentDetail, type PaymentKind, type PaymentMatch } from "./payment";
import "./payment-panel.css";

type Props = {
  detail: PaymentDetail;
  user: string;
  csrf: string;
  busy: boolean;
  onBusyChange?: (busy: boolean) => void;
  done?: () => void;
};
type EditorProps = Props & { kind: PaymentKind };

const money = (minor: number) => new Intl.NumberFormat(getLocale(), {
  maximumFractionDigits: 2,
}).format(minor / 100) + " ISK";
const sourceId = (owner: Owner) => owner.kind + ":" + owner.id;
const label = (kind: PaymentKind) => kind === "repayment" ? msg("还款") : msg("放款");

export function LoanPayment(props: Props) {
  const { detail, user } = props;
  const kind = paymentKind(detail, user);
  const records = detail.payments ?? [];
  if (!kind && !records.length && detail.payment_officer_unavailable !== true) return null;
  return <section className="loan-payment" aria-label={msg("放款与还款")}>
    {detail.payment_officer_unavailable === true ? <p role="status">{msg("暂无可用贷款专员")}</p> : kind && <Editor {...props} kind={kind} key={[user, detail.case.id, detail.case.version].join(":")} />}
    {records.length > 0 && <div className="loan-payment-history">
      <strong>{msg("已核验合同")}</strong>
      {records.map(row => <div key={row.contract_id}>
        <span>{label(row.kind)} · #{row.contract_id}</span>
        <b>{money(row.expected_minor)}</b>
      </div>)}
    </div>}
  </section>;
}

function Editor(props: EditorProps) {
  const { detail, kind, busy, user, csrf, onBusyChange, done } = props;
  const { id, version, borrower_account_id: account, borrower_character_id: borrower } = detail.case;
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const submitting = useRef(false);
  const client = useQueryClient();
  const toast = useContext(ToastContext);
  // Persist the guard across closing and reopening a dialog until the server
  // advances this case version. A connection failure can follow a committed POST.
  const lock = ["loan-payment-lock", user, id, version];
  const { data: hold } = useQuery({
    queryKey: lock, initialData: "", enabled: false, gcTime: Infinity, queryFn: () => "",
  });
  const officers = (detail.payment_officers ?? []).filter(o =>
    o.id !== borrower && o.account_id !== account && paymentId(o.id));
  const limit = paymentLimit(detail, kind);
  const refresh = () => client.invalidateQueries({
    predicate: ({ queryKey: [module, key] }) =>
      (module === "loan" && key !== "contributions") ||
      module === "requests" || module === "approval" || module === "workbench",
  });

  async function submit(owner: Owner, match: PaymentMatch) {
    if (busy || submitting.current || client.getQueryData(lock) || !csrf) return;
    submitting.current = true;
    setSending(true);
    setError("");
    onBusyChange?.(true);
    try {
      await verifyPayment(csrf, id, version, kind, owner, match);
      const success = kind === "repayment" ? msg("还款已核验") : msg("放款已核验");
      client.setQueryData(lock, success);
      toast?.success(success);
      void refresh();
      done?.();
    } catch (err) {
      if (err instanceof LoanWriteError && err.status === 409 && err.code === "loan_contract_invalid") {
        setError(msg("合同不符合核验条件，请核对状态、双方、金额和占用情况。"));
      } else if (err instanceof LoanWriteError && [400, 401, 403, 404, 409].includes(err.status)) {
        setError(err.code === "loan_conflict"
          ? msg("合同已占用或贷款已更新，请刷新核对。")
          : msg("贷款状态或权限已变更，请刷新核对。"));
        void refresh();
      } else {
        client.setQueryData(lock, msg("合同 #{0} 核验结果未确认，请先核对已核验合同，勿重复提交。", match.contract.id));
        void refresh();
      }
    } finally {
      submitting.current = false;
      setSending(false);
      onBusyChange?.(false);
    }
  }

  if (hold) return <div role="status">{hold} <Button type="button" size="sm" variant="outline"
    disabled={busy || sending} onClick={() => void refresh()}>{msg("刷新核对")}</Button></div>;
  if (!officers.length) return <p role="status">{msg("暂无可用贷款专员")}</p>;
  if (!limit) return <p role="status">{msg("待核验金额不可用，请刷新核对。")}</p>;
  const disabled = busy || sending || !csrf;
  return <>
    <div className="loan-payment-head">
      <span>{kind === "repayment" ? msg("剩余应还") : msg("待放款")} <b>{money(limit)}</b></span>
      <Button type="button" size="sm" variant="outline" disabled={disabled}
        onClick={() => { setOpen(!open); setError(""); }}>
        {open ? msg("收起") : kind === "repayment" ? msg("核验还款") : msg("核验放款")}
      </Button>
    </div>
    {open && <div>
      <span>{kind === "repayment" ? msg("收款专员") : msg("放款专员")}</span>
      <strong> {officers.map(o => o.name || "#" + o.id).join(" / ")}</strong>
    </div>}
    {open && <ContractSource detail={detail} kind={kind} officers={officers} user={user}
      disabled={disabled} clearError={() => setError("")} submit={submit} />}
    {error && <p role="alert">{error}</p>}
  </>;
}

function Retry({ retry }: { retry: () => void }) {
  return <div role="alert">{msg("核验资料读取失败")} <Button type="button" variant="outline" size="sm"
    onClick={retry}>{msg("重试")}</Button></div>;
}

type PickerProps = Pick<EditorProps, "detail" | "user" | "kind"> & {
  disabled: boolean;
  officers: Character[];
  clearError: () => void;
  submit: (owner: Owner, match: PaymentMatch) => Promise<void>;
};

function ContractSource(props: PickerProps) {
  const { user, detail, officers, disabled, clearError } = props;
  const [selected, select] = useState("");
  const q = useQuery({
    queryKey: ["loan-payment", "owners", user],
    queryFn: ({ signal }) => getContractOwners(signal),
    retry: false,
  });
  if (q.isError) return <Retry retry={() => void q.refetch()} />;
  if (q.isPending) return <p role="status">{msg("正在读取")}</p>;
  const owners = q.data.owners.filter(o => paymentId(o.id));
  const owner = owners.find(o => sourceId(o) === selected) ??
    owners.find(o => o.kind === "character" && o.id === detail.case.borrower_character_id) ??
    owners.find(o => o.kind === "character" && officers.some(c => c.id === o.id)) ?? owners[0];
  if (!owner) return <p role="status">{msg("没有可读取的合同来源")}</p>;
  return <>
    <div className="loan-payment-field">
      <span>{msg("合同来源")}</span>
      <FormSelect searchable label={msg("合同来源")} disabled={disabled || q.isFetching}
        value={sourceId(owner)} onValueChange={v => { select(v); clearError(); }}
        options={owners.map(o => ({
          value: sourceId(o),
          label: [o.kind === "character" ? msg("角色") : msg("军团"), o.name, "#" + o.id].join(" · "),
        }))} />
    </div>
    <ContractPicker {...props} key={sourceId(owner)} owner={owner} disabled={disabled || q.isFetching} />
  </>;
}

function ContractPicker(props: PickerProps & { owner: Owner }) {
  const { owner, detail, user, officers, kind, disabled, clearError, submit } = props;
  const [id, select] = useState("");
  const key = ["loan-payment", user, sourceId(owner)];
  const list = useInfiniteQuery({
    queryKey: [...key, "list"],
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams({ type: "item_exchange", status: "finished" });
      if (pageParam) params.set("before", pageParam);
      return getContracts(owner, params, signal);
    },
    getNextPageParam: ({ next_cursor }, _, __, seen) =>
      next_cursor && !seen.includes(next_cursor) ? next_cursor : undefined,
    retry: false,
  });
  const matches = new Map<string, PaymentMatch>();
  for (const page of list.data?.pages ?? []) {
    for (const c of page.items) {
      const match = matchPayment(detail, kind, c, officers);
      if (match) matches.set(c.id, match);
    }
  }
  const selected = matches.get(id);
  const check = useQuery({
    queryKey: [...key, "cash", id],
    enabled: !!selected,
    retry: false,
    queryFn: async ({ signal }) => {
      const data = await getContract(owner, id, signal);
      if (data.contract.id !== id || !data.details.some(d => d.part === "items" && d.state === "ready"))
        return null;
      const { items, next_cursor } = await getItems(owner, id, "", signal);
      return items.length || next_cursor ? null : data.contract;
    },
  });
  if (list.isError) return <Retry retry={() => void list.refetch()} />;
  if (list.isPending) return <p role="status">{msg("正在读取")}</p>;
  const actual = check.data && matchPayment(detail, kind, check.data, officers);
  const verified = selected && actual && actual.amount === selected.amount &&
    actual.from.id === selected.from.id && actual.to.id === selected.to.id &&
    actual.contract.date_completed === selected.contract.date_completed;
  return <>
    {matches.size ? <div className="loan-payment-field">
      <span>{msg("合同编号")}</span>
      <FormSelect label={msg("合同编号")} searchable value={selected ? id : ""}
        placeholder={msg("选择已完成的合同")} disabled={disabled || list.isFetching}
        onValueChange={v => { select(v); clearError(); }}
        options={Array.from(matches, ([value, m]) => ({
          value, label: "#" + value + " · " + (kind === "repayment" ? m.to.name : m.from.name) + " · " + money(m.amount),
        }))} />
    </div> : <p role="status">{msg("未找到匹配合同，请核对方向、金额和同步状态。")}</p>}
    {list.hasNextPage && <Button type="button" size="sm" variant="outline" disabled={disabled || list.isFetching}
      onClick={() => void list.fetchNextPage()}>{msg("查找更早合同")}</Button>}
    {selected && (check.isError ? <Retry retry={() => void check.refetch()} /> :
      check.isPending || check.isFetching ? <p role="status">{msg("正在读取")}</p> :
      !verified || !actual ? <p role="alert">{msg("请使用明细已同步且不含物品的纯 ISK 合同。")}</p> :
      <>
        <div className="loan-payment-preview">
          <span>{actual.from.name || actual.from.id} → {actual.to.name || actual.to.id}</span>
          <time dateTime={actual.contract.date_completed}>{new Date(actual.contract.date_completed).toLocaleString(getLocale())}</time>
        </div>
        <Button type="button" disabled={disabled || list.isFetching}
          onClick={() => void submit(owner, actual)}>
          {kind === "repayment" ? msg("确认核验还款 {0}", money(actual.amount)) : msg("确认核验放款 {0}", money(actual.amount))}
        </Button>
      </>)}
  </>;
}
