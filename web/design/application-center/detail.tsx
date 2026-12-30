import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Clock3, CircleAlert } from "lucide-react";
import { FormTextArea } from "@/components/ui/form-fields";
import { useToast } from "@/components/ui/toast-context";
import { Button, Modal, Select, Segments, Status } from "@/member-next/ui";
import {
  action,
  applicant,
  caption,
  money,
  phase,
  stamp,
  type State,
  type Ticket,
} from "./model";
import { t } from "./copy";
import { getLocale } from "@/lib/i18n";
import { CashInput } from "./cash-input";
import { CopyRemark, Officer, PledgePicker } from "./contract-parts";
import {
  assets,
  officers,
  canCancelTicket,
  canWithdrawTicket,
  unreservedAssets,
  pledgeRef,
  validCash,
  type Pledge,
} from "./rules";
type Props = {
  row: Ticket;
  rows: Ticket[];
  history: boolean;
  close: () => void;
  update: (next: Ticket) => void;
};
type Mode =
  | "record"
  | "detail"
  | "withdraw"
  | "cancel"
  | "accept"
  | "decline"
  | "unpledge";
const cancelLabel = t("申请取消", "Request cancellation");
const back = t("返回", "Back");
const itemNames = (ids: string[]) =>
  assets
    .filter((a) => ids.includes(a.id))
    .map((a) => a.name)
    .join(" · ");
const done = t("办结", "Complete");
function route(r: Ticket): [string[], number] {
  const submitted = t("提交申请", "Submitted");
  const review = t("审核", "Review");
  const deliver = t("发放", "Delivery");
  const claim = t("领取", "Claim");
  if (r.author)
    return [
      [t("收到邀请", "Invited"), t("担保决定", "Decision")],
      r.state === "invite" ? 1 : 2,
    ];
  if (r.kind === "loan")
    return [
      [
        submitted,
        t("担保与审批", "Coverage & review"),
        t("放款", "Disbursement"),
        t("还款", "Repayment"),
        done,
      ],
      r.state === "settled"
        ? 5
        : r.state === "active"
          ? 3
          : r.state === "funding"
            ? 2
            : 1,
    ];
  if (r.kind === "contribution")
    return [
      [t("登记出借", "Registered"), t("核验入金", "Verify deposit"), done],
      r.state === "closed" ? 3 : 1,
    ];
  const plan =
    r.kind === "exchange"
      ? [t("扣除果壳币", "Coins debited"), deliver, claim, done]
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
export function Detail({ row: r, rows, history, close, update }: Props) {
  const toast = useToast();
  const [mode, change] = useState<Mode>(history ? "record" : "detail");
  const [text, write] = useState("");
  const [method, setMethod] = useState("invite");
  const [amt, assign] = useState(String(r.gap ?? 0));
  const [recipient, setRecipient] = useState(officers[0]);
  const [officer, setOfficer] = useState(officers[0]);
  const choices = unreservedAssets(rows, r.pilot);
  const [ids, selectAssets] = useState<string[]>(() =>
    choices.slice(0, 1).map((x) => x.id),
  );
  const total = choices
    .filter((a) => ids.includes(a.id))
    .reduce((sum, a) => sum + a.value, 0);
  const pledges = r.pledges ?? [];
  const pending = pledges.find((p) => p.status === "pending");
  const markPending = (status: Pledge["status"]): Pledge[] =>
    pledges.map((p) => (p === pending ? { ...p, status } : p));
  const deposit = r.kind === "contribution" && r.state === "verify";
  const memo = deposit ? "GNV-LOAN-DEPOSIT-" + r.id : pending?.ref;
  const [error, warn] = useState("");
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  const [stateLabel, tone] = phase[r.state];
  const [steps, stage] = route(r);
  const batch = rows.filter((i) => r.batch && r.batch === i.batch);
  const reference = r.batch || r.reference;
  const tab = mode === "record" ? "record" : "detail";
  const changeMode = (v: Mode) => {
    change(v);
    warn("");
  };
  const canWithdraw = canWithdrawTicket(r);
  const canCancel = canCancelTicket(r);
  const stop = ["withdrawn", "cancelled", "declined", "rejected"].includes(
    r.state,
  );
  const toChange = mode !== "detail" && mode !== "record";
  const secure = r.state === "secure";
  const pledge = method === "asset";
  const basis = Number(amt);
  const send = (
    state: State,
    title: string,
    note?: string,
    changes?: Partial<Ticket>,
  ) => {
    if (rows.find((row) => row.key === r.key) !== r) return;
    update({
      ...r,
      ...changes,
      state,
      logs: [
        {
          title,
          by: applicant,
          at: Math.max(Date.now(), r.logs[0].at + 60000),
          note,
        },
        ...r.logs,
      ],
    });
  };
  const withdrawLabel =
    r.kind === "exchange"
      ? t("撤销兑换", "Undo redemption")
      : r.kind === "contribution"
        ? t("取消出借", "Cancel deposit")
        : t("撤回申请", "Withdraw");
  const isCancel = mode === "cancel";
  const confirm = () => {
    if (
      (isCancel && !canCancel) ||
      (mode === "withdraw" && !canWithdraw) ||
      (["accept", "decline"].includes(mode) && r.state !== "invite")
    )
      return;
    if (isCancel && !text.trim()) {
      warn(t("请填写取消原因", "Enter a reason"));
      return;
    }
    switch (mode) {
      case "unpledge":
        if (!pending || r.state !== "pledge") return;
        return send(
          "secure",
          t("已取消待交付抵押", "Pending pledge cancelled"),
          pending.ref,
          {
            pledges: markPending("released"),
            gap: (r.gap ?? 0) + pending.amount,
          },
        );
      case "cancel":
        return send(
          "cancel",
          t("已提交取消申请", "Cancellation requested"),
          text.trim(),
          { reason: text.trim() },
        );
      case "withdraw":
        return send(
          r.kind === "exchange" || r.kind === "contribution"
            ? "cancelled"
            : "withdrawn",
          r.kind === "exchange"
            ? t(
                "兑换已撤销，果壳币已退回",
                "Redemption cancelled. Coins refunded.",
              )
            : t("已撤销", "Withdrawn"),
          undefined,
          pending
            ? {
                pledges: markPending("released"),
                gap: (r.gap ?? 0) + pending.amount,
              }
            : undefined,
        );
      case "accept":
        return send(
          "accepted",
          t("已接受担保邀请", "Guarantee accepted"),
          money(r.amount, true),
        );
      case "decline":
        return send("declined", t("已拒绝担保邀请", "Guarantee declined"));
    }
  };
  const value = r.amount ? money(r.amount, true) : r.item;
  const heading = r.author
    ? t("担保金额", "Guarantee amount")
    : ["solo", "srp"].includes(r.kind)
      ? t("核损金额", "Assessed loss")
      : ["titan", "supercarrier"].includes(r.kind)
        ? t("补贴金额", "Subsidy")
        : r.kind === "loan"
          ? t("借款本金", "Principal")
          : r.kind === "contribution"
            ? t("出借金额", "Deposit")
            : t("申请内容", "Request");
  const fields: [string, string][] = [
    [
      r.author ? t("借款人", "Borrower") : t("申请角色", "Character"),
      r.author || r.pilot,
    ],
    ...(r.amount > 0 ? [[t("项目", "Item"), r.item] as [string, string]] : []),
    ...(r.facts ?? []),
  ];
  if (r.redemption)
    fields.push([
      r.state === "cancelled"
        ? t("已退回", "Refunded")
        : t("已扣除", "Debited"),
      r.redemption.charge.toLocaleString(getLocale()) + t(" 果壳币", " coins"),
    ]);
  if (deposit)
    fields.push(
      [
        t("合同类型", "Contract type"),
        t("物品交换 · 无物品", "Item exchange · No items"),
      ],
      [t("付款方", "Payer"), r.payer ?? r.pilot],
      [t("支付金额", "You pay"), money(r.amount, true)],
      [t("收取金额", "You receive"), money(0, true)],
    );
  for (const p of pledges) {
    if (p.status === "released") continue;
    if (p.status === "linked") {
      fields.push(
        [
          t("已交付，待核验", "Delivered, awaiting review"),
          itemNames(p.ids) + " · " + money(p.amount, true),
        ],
        [t("接收角色", "Recipient"), p.officer],
        [t("合同备注", "Contract memo"), p.ref],
      );
    } else {
      fields.push(
        [t("抵押物品", "Collateral items"), itemNames(p.ids)],
        [t("抵押金额", "Coverage"), money(p.amount, true)],
        [t("交付角色", "Sender"), r.pilot],
        [t("接收角色", "Recipient"), p.officer],
        [
          t("物品交换", "Item exchange"),
          t("支付 0 ISK · 收取 0 ISK", "Pay 0 ISK · Receive 0 ISK"),
        ],
      );
    }
  }
  if (r.batch)
    fields.push([t("合同接收角色", "Contract recipient"), "Hajimi6"]);
  const submitInfo = () => {
    if (r.state !== "info") return;
    if (!text.trim()) {
      warn(t("请填写补充说明", "Add your response"));
      return;
    }
    send("review", t("已补交材料", "Information added"), text.trim(), {
      reason: undefined,
    });
  };
  const security = () => {
    if (!secure || pending) return;
    if (!validCash(amt) || basis > (r.gap ?? 0)) {
      warn(
        t(
          "请输入不超过剩余缺口的正整数 ISK",
          "Enter a positive whole amount within the remaining gap",
        ),
      );
      return;
    }
    const rest = (r.gap ?? 0) - basis;
    if (pledge) {
      if (!ids.length || !ids.every((id) => choices.some((a) => a.id === id))) {
        warn(t("请选择可用的抵押物品", "Choose available collateral"));
        return;
      }
      if (basis > Math.floor(total * 0.8)) {
        warn(t("抵押物折算后不足", "Insufficient collateral"));
        return;
      }
      const ref = pledgeRef();
      send(
        "pledge",
        t("已登记抵押物，等待交付", "Collateral registered, awaiting delivery"),
        itemNames(ids) +
          " · " +
          money(basis, true) +
          " · " +
          officer +
          " · " +
          ref,
        {
          gap: rest,
          pledges: [
            ...pledges,
            { ref, ids, officer, amount: basis, status: "pending" },
          ],
        },
      );
      return;
    }
    const invitation = recipient + " · " + money(basis, true);
    send(
      rest ? "secure" : "securing",
      t("已发出担保邀请", "Invitation sent"),
      invitation,
      {
        gap: rest,
        facts: [
          ...(r.facts ?? []),
          [t("待回应担保", "Pending guarantee"), invitation],
        ],
      },
    );
  };
  const explanation =
    mode === "unpledge"
      ? t(
          "取消后将恢复本次抵押额度，可重新选择物品。",
          "Restore this amount to the remaining gap and choose items again.",
        )
      : mode === "accept"
        ? t(
            "接受后将占用你的可用担保额度。",
            "Accepting reserves part of your guarantee limit.",
          )
        : mode === "decline"
          ? t(
              "拒绝后，借款人可重新邀请其他担保人。",
              "The borrower can invite someone else.",
            )
          : isCancel
            ? t(
                "未经确认前，原发放流程仍可能完成。",
                "Delivery may still complete while cancellation is reviewed.",
              )
            : r.kind === "exchange"
              ? t(
                  "尚未开始发放，撤销后将全额退回果壳币。",
                  "Delivery has not started. Coins will be refunded in full.",
                )
              : r.kind === "loan"
                ? t(
                    "撤回将释放担保占用。已在游戏内交付的物品需另行联系专员退还。",
                    "Guarantees are released. Contact the officer to recover delivered items.",
                  )
                : t("确认撤销这笔尚未办结的记录？", "Withdraw this request?");
  const decision =
    mode === "unpledge"
      ? t("确认取消", "Confirm cancellation")
      : mode === "accept"
        ? t("确认接受", "Confirm acceptance")
        : mode === "decline"
          ? t("确认拒绝", "Decline")
          : isCancel
            ? t("提交取消申请", "Submit cancellation")
            : t("确认撤销", "Confirm withdrawal");
  let right: ReactNode = (
    <Button variant="outline" onClick={close}>
      {t("关闭", "Close")}
    </Button>
  );
  if (tab === "record")
    right = (
      <Button variant="outline" onClick={() => changeMode("detail")}>
        {t("返回详情", "Details")}
      </Button>
    );
  else if (toChange)
    right = (
      <>
        <Button variant="outline" onClick={() => changeMode("detail")}>
          {back}
        </Button>
        <Button
          variant={mode === "accept" ? "default" : "destructive"}
          onClick={confirm}
        >
          {decision}
        </Button>
      </>
    );
  else if (r.state === "info")
    right = (
      <Button onClick={submitInfo}>{t("提交补充", "Submit response")}</Button>
    );
  else if (r.state === "invite")
    right = (
      <>
        <Button variant="outline" onClick={() => changeMode("decline")}>
          {t("拒绝", "Decline")}
        </Button>
        <Button onClick={() => changeMode("accept")}>
          {t("接受担保", "Accept guarantee")}
        </Button>
      </>
    );
  else if (secure)
    right = (
      <Button onClick={security}>
        {pledge ? t("登记抵押物", "Register pledge") : t("发送邀请", "Invite")}
      </Button>
    );
  else if (r.state === "pledge" && pending)
    right = (
      <Button
        onClick={() =>
          send(
            (r.gap ?? 0) > 0 ? "secure" : "securing",
            t(
              "模拟合同已关联，待专员审核",
              "Sample contract linked for review",
            ),
            pending.ref,
            { pledges: markPending("linked") },
          )
        }
      >
        {t("关联样例合同", "Link sample contract")}
      </Button>
    );
  else if (deposit && memo) right = <CopyRemark value={memo} />;
  else if (reference && r.state === "claim")
    right = (
      <Button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(reference);
            toast.success(t("编号已复制", "Reference copied"));
          } catch {
            warn(t("请手动复制编号", "Copy the reference manually"));
          }
        }}
      >
        <Copy size={15} />
        {t("复制编号", "Copy ID")}
      </Button>
    );
  return (
    <Modal
      title={caption(r).label + " #" + r.id}
      close={close}
      className="ac-detail"
      footer={
        <>
          {mode === "detail" && (canWithdraw || canCancel) && (
            <Button
              className="ac-secondary"
              variant="ghost"
              onClick={() => changeMode(canWithdraw ? "withdraw" : "cancel")}
            >
              {canWithdraw ? withdrawLabel : cancelLabel}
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
          {!toChange && (
            <Segments
              items={[
                { id: "detail", label: t("申请详情", "Details") },
                {
                  id: "record",
                  label: t("处理记录", "Activity"),
                  count: r.logs.length,
                },
              ]}
              value={tab}
              onChange={(v) => {
                change(v as Mode);
                warn("");
              }}
              label={t("单据内容", "Request detail")}
            />
          )}
          {toChange ? (
            <div className="ac-decision">
              <h3>{decision}</h3>
              <p>{explanation}</p>
              {isCancel && (
                <label>
                  {t("取消原因", "Reason")} *
                  <FormTextArea
                    required
                    aria-invalid={!!error}
                    aria-describedby={error ? "ac-detail-error" : undefined}
                    value={text}
                    maxLength={200}
                    onChange={(e) => {
                      write(e.target.value);
                      warn("");
                    }}
                    rows={3}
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
              {r.reason && (
                <p className="ac-message">
                  <CircleAlert size={16} />
                  {r.reason}
                </p>
              )}
              <dl>
                {fields.map(([k, v], i) => (
                  <div key={i}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
                {deposit && <Officer value={officer} change={setOfficer} />}
                {reference && (
                  <div>
                    <dt>
                      {r.batch
                        ? t("合并结算编号", "Batch ID")
                        : t("业务编号", "Reference")}
                    </dt>
                    <dd>
                      <code>{reference}</code>
                    </dd>
                  </div>
                )}
                {memo && (
                  <div>
                    <dt>{t("合同备注", "Contract memo")}</dt>
                    <dd className="ac-contract-note">
                      <code>{memo}</code>
                      {pending && (
                        <>
                          <Button
                            variant="outline"
                            onClick={() => changeMode("unpledge")}
                          >
                            {t("取消待交付", "Cancel delivery")}
                          </Button>
                          <CopyRemark value={memo} />
                        </>
                      )}
                    </dd>
                  </div>
                )}
              </dl>
              {!!batch.length && (
                <div className="ac-batch">
                  <b>
                    {t("合并发放", "Batch delivery")} · {batch.length}
                  </b>
                  {batch.map((i) => (
                    <p key={i.key}>
                      #{i.id}　{i.item}
                    </p>
                  ))}
                  <small>
                    {t(
                      "请使用主角色在游戏内领取合同。",
                      "Claim this contract in game on your main character.",
                    )}
                  </small>
                </div>
              )}
              {r.state === "info" && (
                <label className="ac-notes">
                  {t("补充说明", "Your response")} *
                  <FormTextArea
                    required
                    aria-invalid={!!error}
                    aria-describedby={error ? "ac-detail-error" : undefined}
                    placeholder={t(
                      "填写所需材料或链接",
                      "Add the requested details or link",
                    )}
                    value={text}
                    rows={3}
                    maxLength={1000}
                    onChange={(e) => {
                      write(e.target.value);
                      warn("");
                    }}
                  />
                </label>
              )}
              {secure && (
                <div className="ac-security">
                  <div>
                    <b>{t("待分配缺口", "Unallocated")}</b>
                    <b>{money(r.gap || 0, true)}</b>
                  </div>
                  <Segments
                    label={action(r)}
                    items={[
                      { id: "invite", label: t("他人担保", "Guarantor") },
                      { id: "asset", label: t("物品抵押", "Collateral") },
                    ]}
                    value={method}
                    onChange={(v) => {
                      setMethod(v);
                      warn("");
                    }}
                  />
                  {pledge ? (
                    <>
                      <PledgePicker
                        choices={choices}
                        ids={ids}
                        change={(next) => {
                          selectAssets(next);
                          warn("");
                        }}
                        total={total}
                      />
                      <dl>
                        <Officer value={officer} change={setOfficer} />
                      </dl>
                    </>
                  ) : (
                    <Select
                      label={t("选择担保人", "Guarantor")}
                      value={recipient}
                      onValueChange={setRecipient}
                      options={["青岚", "北辰"].map((s) => ({
                        value: s,
                        label: s,
                      }))}
                    />
                  )}
                  <label>
                    {t("本次金额（ISK）", "Amount (ISK)")} *
                    <CashInput
                      value={amt}
                      onValue={(value) => {
                        assign(value);
                        warn("");
                      }}
                      invalid={!!error}
                      describedBy={error ? "ac-detail-error" : undefined}
                    />
                  </label>
                </div>
              )}
            </>
          )}
          {error && (
            <p ref={alert} id="ac-detail-error" role="alert">
              {error}
            </p>
          )}
        </section>
      </div>
    </Modal>
  );
}
