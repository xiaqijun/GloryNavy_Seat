import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Clock3, CircleAlert, Copy } from "lucide-react";
import { FormTextArea } from "@/components/ui/form-fields";
import { RewardSummary } from "@/components/reward-summary";
import { useToast } from "@/components/ui/toast-context";
import { Button, Modal, Segments, Status } from "../../ui";
import { APIError } from "@/lib/http";
import { refreshApprovalQueue } from "@/modules/approval/cache";
import { msg, getLocale } from "@/lib/i18n";
import { isSaved, write } from "@/modules/exchange/api";
import { post, isCase } from "@/modules/welfare/api";
import { detail } from "@/modules/loan/api";
import { cancelAction } from "../operations/records";
import { LoanActions } from "./loan-detail";
import { caption, money, stamp, ticketPhase, type Ticket } from "./model";
type Props = {
  row: Ticket;
  actionsReady: boolean;
  rows: Ticket[];
  history: boolean;
  user: string;
  csrf: string;
  recipient?: string;
  lenderCorporations: { id: string; name: string }[];
  onSuccess: () => void;
  close: () => void;
};
const done = msg("办结");
function route(r: Ticket): [string[], number] {
  const submitted = msg("提交申请");
  const review = msg("审核");
  const deliver = msg("发放");
  const claim = msg("领取");
  if (r.author)
    return [[msg("收到邀请"), msg("担保决定")], r.state === "invite" ? 1 : 2];
  if (r.kind === "loan")
    return [
      [submitted, msg("担保与审批"), msg("放款"), msg("还款"), done],
      r.state === "settled"
        ? 5
        : r.state === "active" || r.state === "overdue"
          ? 3
          : r.state === "funding"
            ? 2
            : 1,
    ];
  if (r.kind === "contribution")
    return [
      [msg("登记出借"), msg("核验入金"), done],
      r.state === "closed" ? 3 : 1,
    ];
  const plan =
    r.kind === "exchange"
      ? [msg("扣除果壳币"), deliver, claim, done]
      : [submitted, review, deliver, claim, done];
  return [
    plan,
    r.state === "closed"
      ? plan.length
      : r.state === "claim"
        ? plan.length - 2
        : ["payout", "blocked", "cancel"].includes(r.state)
          ? plan.length - 3
          : 1,
  ];
}

function cancellation(r: Ticket) {
  if (r.source === "exchange") {
    if (r.batch || r.state === "claim") return;
    const allowed = cancelAction(r.data, true);
    return allowed === "withdrawn"
      ? "withdraw"
      : allowed === "cancel_requested"
        ? "cancel"
        : undefined;
  }
  if (r.source !== "welfare") return;
  if (["submitted", "information", "external"].includes(r.data.state))
    return "withdraw";
  if (
    ["approved", "executing"].includes(r.data.state) &&
    !r.data.detail.delivery &&
    !r.batch &&
    r.state !== "claim" &&
    r.data.detail.payment_status !== "coins_credited"
  )
    return "cancel";
}
function facts(r: Ticket, recipient?: string) {
  const list: [string, string][] = [];
  function field(name: string, value?: string) {
    if (value) list.push([name, value]);
  }
  function identifier(name: string, value?: string) {
    if (value && /^[1-9]\d*$/.test(value)) field(name, value);
  }
  if (r.author) field(msg("借款角色"), r.author);
  field(
    r.source === "guarantee"
      ? msg("担保角色")
      : r.batch || r.source === "loan" || r.source === "contribution"
        ? msg("相关角色")
        : msg("接收角色"),
    r.pilot,
  );
  if (r.batch) field(msg("合同接收角色"), recipient || "—");
  if (r.source === "welfare") {
    const d = r.data.detail;
    field(msg("舰船"), d.loss_evidence?.ship_name);
    identifier(msg("损失编号"), d.killmail_id);
    identifier(msg("活动编号"), d.event_id);
    field(msg("项目"), d.rule?.project_name);
    identifier(
      d.purchase || ["supercarrier", "titan", "capital"].includes(r.data.kind)
        ? msg("购舰合同")
        : msg("关联合同"),
      d.purchase?.id || d.contract_id,
    );
    identifier(msg("证明合同"), d.supporting_contract_id);
    identifier(msg("发放合同"), d.delivery?.contract.id);
    field(
      msg("申请说明"),
      r.logs.find((e) => e.action === "apply")?.note ?? d.description,
    );
    field(msg("凭证"), d.evidence);
    field(msg("取消原因"), d.cancellation?.reason);
    field(msg("处理说明"), d.cancellation?.review_note || d.review_note);
  } else if (r.source === "exchange") {
    const v = r.data;

    field(msg("兑换份数"), String(v.units ?? 1));
    if (!v.content && v.quantity !== (v.units ?? 1))
      field(msg("物品数量"), v.quantity.toLocaleString(getLocale()));
    field(msg("扣除果壳币"), (v.coins_minor / 100).toLocaleString(getLocale()));
    field(
      msg("发放合同"),
      v.delivery?.contracts.map((c) => "#" + c.id).join(" · "),
    );
    field(msg("处理说明"), v.note);
    if (v.state === "cancelled")
      field(
        msg("退回果壳币"),
        (v.coins_minor / 100).toLocaleString(getLocale()),
      );
  } else if (r.source === "loan") {
    const v = r.data;
    field(msg("资金池"), v.pool_name);
    field(msg("应还本息"), money(v.total_due_minor / 100, true));
    field(msg("期数"), String(v.installment_count));
    const due = v.first_due_at || v.requested_due_at;
    if (due) field(msg("首次还款"), stamp(Date.parse(due), true));
  } else if (r.source === "contribution") {
    field(
      msg("资金来源"),
      r.data.lender_kind === "corporation" ? msg("军团") : msg("个人"),
    );
    identifier(msg("入金合同"), r.data.contract_id);
  } else field(msg("借款编号"), "#" + r.data.case_id);
  field(msg("提交时间"), stamp(r.created, true));
  return list;
}
function LoanPanel({
  row: r,
  user,
  csrf,
  onSuccess,
  lenderCorporations,
  onBusyChange,
}: Props & { onBusyChange: (busy: boolean) => void }) {
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["requests", user, "loan-detail", r.id, r.data.version],
    queryFn: ({ signal }) => detail(r.id, signal),
    enabled: r.source === "loan",
    retry: false,
  });
  const shared = { user, csrf, onSuccess, lenderCorporations, onBusyChange };
  if (r.source === "contribution")
    return (
      <LoanActions
        {...shared}
        record={{ kind: "contribution", data: r.data }}
      />
    );
  if (r.source === "guarantee")
    return (
      <LoanActions {...shared} record={{ kind: "guarantee", data: r.data }} />
    );
  if (r.source !== "loan") return null;
  if (q.isPending) return <p role="status">{msg("加载中")}</p>;
  if (
    !q.isSuccess ||
    q.data.case.id !== r.id ||
    q.data.case.borrower_account_id !== user ||
    q.data.case.version !== r.data.version
  )
    return (
      <p role="alert">
        {msg("借款详情已变化或暂不可用")}{" "}
        <Button
          variant="link"
          onClick={() =>
            void client.invalidateQueries({ queryKey: ["requests", user] })
          }
        >
          {msg("重试")}
        </Button>
      </p>
    );
  return <LoanActions {...shared} record={{ kind: "loan", data: q.data }} />;
}

export function Detail(props: Props) {
  const { row: r, rows, history, close, user, csrf, onSuccess, recipient } = props;
  const client = useQueryClient();
  const [tab, change] = useState(history ? "record" : "detail");
  const [selection, setMode] = useState<"withdraw" | "cancel">();
  const [text, edit] = useState("");
  const [reason, explain] = useState("");
  const [error, warn] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const retry = useRef<{ body: string; key: string } | null>(null);
  const toast = useToast();
  const [stateLabel, tone] = ticketPhase(r);
  const [steps, stage] = route(r);
  const stop = [
    "withdrawn",
    "cancelled",
    "declined",
    "rejected",
    "reversed",
  ].includes(r.state);
  const heading =
    r.source === "exchange"
      ? msg("兑换物品")
      : r.amount
        ? msg("金额")
        : msg("申请内容");
  const value = r.hint ?? (r.amount ? money(r.amount) : r.item);
  const batch = r.batch ? rows.filter((i) => i.batch === r.batch) : [];
  const reference =
    r.batch ||
    r.reference ||
    (r.source === "contribution" ? "DEP-" + r.id : "");
  const fields = facts(r, recipient);
  const allowed = props.actionsReady ? cancellation(r) : undefined;
  const mode = selection === allowed ? selection : undefined;
  const canRespond = props.actionsReady && r.source === "welfare" && r.state === "info";
  const decision =
    allowed === "cancel"
      ? msg("申请取消")
      : r.source === "exchange"
        ? msg("撤销兑换")
        : msg("撤回申请");
  const changeMode = (target?: typeof mode) => {
    if (!busy) {
      setMode(target);
      warn("");
    }
  };
  const submit = async () => {
    if (
      lock.current ||
      busy ||
      (mode && mode !== allowed) ||
      (!mode && !canRespond)
    )
      return;
    const note = mode === "cancel" ? reason.trim() : mode ? "" : text.trim();
    if (!note && mode !== "withdraw") {
      warn(mode ? msg("请填写取消原因") : msg("请填写补充说明"));
      return;
    }
    const body = JSON.stringify([r.key, r.data.version, mode, note]);
    if (retry.current?.body !== body)
      retry.current = { body, key: crypto.randomUUID() };
    const request_key = retry.current.key;
    lock.current = true;
    setBusy(true);
    warn("");
    try {
      if (r.source === "exchange" && mode) {
        const state = cancelAction(r.data, true);
        if (!state) return;
        const response = await write(
          "/rewards/orders/" + r.id,
          csrf,
          { request_key, state, note, version: r.data.version },
          isSaved,
        );
        if (!response.saved) throw new Error();
      } else if (r.source === "welfare" && r.data.account_id === user) {
        const action =
          mode === "withdraw"
            ? "cancel"
            : mode === "cancel"
              ? "request_cancel"
              : "resubmit";
        const response = await post("commands", csrf, {
          request_key,
          action,
          id: r.id,
          version: r.data.version,
          corporation_id: r.data.corporation_id,
          note,
          ...(!mode ? { detail: { evidence: note } } : {}),
        });
        if (
          !isCase(response) ||
          response.id !== r.id ||
          response.account_id !== user
        )
          throw new Error();
      } else return;
      onSuccess();
    } catch (e) {
      // Reconcile a conflicting or unconfirmed write by reading, never replay it.
      if (!(e instanceof APIError) || ![400, 422].includes(e.status)) {
        void client.invalidateQueries({ queryKey: ["requests", user] });
        void client.invalidateQueries({ queryKey: ["exchange", "orders", user] });
        refreshApprovalQueue(client, user);
      }
      warn(
        e instanceof APIError
          ? msg(e.message)
          : msg("提交结果未知，请先刷新记录核对"),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const back = () => {
    if (!busy) close();
  };
  const right = mode ? (
    <>
      <Button disabled={busy} variant="ghost" onClick={() => changeMode()}>
        {msg("返回")}
      </Button>
      <Button disabled={busy} onClick={() => void submit()}>
        {busy
          ? msg("正在提交")
          : mode === "withdraw"
            ? msg("确认撤销")
            : msg("提交申请")}
      </Button>
    </>
  ) : (
    <>
      <Button disabled={busy} variant="outline" onClick={back}>
        {msg("关闭")}
      </Button>
      {tab === "detail" && canRespond && (
        <Button disabled={busy} onClick={() => void submit()}>
          {msg("提交补充")}
        </Button>
      )}
      {tab === "detail" && reference && r.state === "claim" && (
        <Button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(reference);
              toast.success(msg("已复制结算编号"));
            } catch {
              warn(msg("复制失败，请手动复制"));
            }
          }}
        >
          <Copy size={15} />
          {msg("复制结算编号")}
        </Button>
      )}
    </>
  );
  return (
    <Modal
      title={caption(r).label + " #" + r.id}
      close={back}
      className="ac-detail"
      footer={
        <>
          {tab === "detail" && !mode && allowed && (
            <Button
              className="ac-secondary"
              variant="ghost"
              disabled={busy}
              onClick={() => changeMode(allowed)}
            >
              {decision}
            </Button>
          )}
          {right}
        </>
      }
    >
      <div className="ac-split">
        <aside>
          <Status tone={tone}>{stateLabel}</Status>
          <small>{heading}</small>
          <strong>{value}</strong>
          <ol>
            {steps
              .map((s, i) => (
                <li
                  key={s}
                  className={i < stage ? "done" : i === stage ? "now" : ""}
                  aria-current={i === stage ? "step" : undefined}
                >
                  <i>
                    {i < stage ? (
                      <Check size={12} />
                    ) : i === stage ? (
                      <Clock3 size={13} />
                    ) : null}
                  </i>
                  {stop && i === stage ? stateLabel : s}
                </li>
              ))
              .slice(0, stop ? stage + 1 : undefined)}
          </ol>
        </aside>
        <section>
          {!mode && (
            <Segments
              items={[
                { id: "detail", label: msg("申请详情") },
                {
                  id: "record",
                  label: msg("处理记录"),
                  count: r.logs.length,
                },
              ]}
              value={tab}
              onChange={(v) => {
                if (!busy) change(v);
                warn("");
              }}
              label={msg("单据内容")}
            />
          )}
          {mode ? (
            <div className="ac-decision">
              <h3>{decision}</h3>
              <p>
                {mode === "cancel"
                  ? msg("取消申请需审核，审核通过后生效。")
                  : r.source === "exchange"
                    ? msg("撤销后退回本次兑换的果壳币。")
                    : msg("撤回后将停止审批。")}
              </p>
              {mode === "cancel" && (
                <label>
                  {msg("取消原因")} *{" "}
                  <FormTextArea
                    required
                    rows={3}
                    maxLength={200}
                    value={reason}
                    onChange={(e) => {
                      explain(e.target.value);
                      warn("");
                    }}
                  />
                </label>
              )}
            </div>
          ) : tab === "record" ? (
            <ol className="ac-logs">
              {r.logs.map((event, i) => (
                <li key={i}>
                  <div>
                    <b>{event.title}</b>
                    <time>{stamp(event.at)}</time>
                  </div>
                  <small>{event.by}</small>
                  {event.note && <p>{event.note}</p>}
                </li>
              ))}
            </ol>
          ) : (
            <>
              {r.state === "payout" && r.contractCheck === "reauthorize" && (
                <p className="ac-message">
                  <CircleAlert size={16} />
                  {msg("请在「我的角色」中更新接收角色的 EVE 授权。")}
                </p>
              )}
              {r.state === "blocked" && (
                <p className="ac-message">
                  <CircleAlert size={16} />
                  {msg("核验异常，请联系经办人员")}
                </p>
              )}
              <dl>
                {fields.map(([label, v]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
                {reference && (
                  <div>
                    <dt>{r.batch ? msg("合并结算编号") : msg("业务编号")}</dt>
                    <dd>
                      <code>{reference}</code>
                    </dd>
                  </div>
                )}
              </dl>
              {r.source === "welfare" && r.data.detail.rewards && (
                <RewardSummary compact rewards={r.data.detail.rewards} />
              )}
              {r.source === "exchange" && r.data.content && (
                <RewardSummary compact rewards={r.data.content} />
              )}
              {batch.length > 0 && (
                <div className="ac-batch">
                  <b>
                    {msg("合并发放")} · {batch.length}
                  </b>
                  {batch.map((i) => (
                    <p key={i.key}>
                      {caption(i).label} #{i.id}　{i.item}
                      {i.amount ? " · " + money(i.amount) : ""}
                    </p>
                  ))}
                </div>
              )}
              {canRespond && (
                <label className="ac-notes">
                  {msg("补充说明")} *
                  <FormTextArea
                    required
                    value={text}
                    rows={3}
                    maxLength={1000}
                    disabled={busy}
                    aria-invalid={!!error}
                    onChange={(e) => {
                      edit(e.target.value);
                      warn("");
                    }}
                  />
                </label>
              )}
              {r.source !== "welfare" && r.source !== "exchange" && (
                <LoanPanel {...props} onBusyChange={setBusy} />
              )}
            </>
          )}
          {error && (
            <p className="ac-message" role="alert">
              <CircleAlert size={16} />
              {error}
            </p>
          )}
        </section>
      </div>
    </Modal>
  );
}
