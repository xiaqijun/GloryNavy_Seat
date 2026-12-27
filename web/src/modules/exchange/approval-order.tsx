import { FormTextArea } from "@/components/ui/form-fields";
import { ClipboardCheck, PackageCheck } from "lucide-react";
import { ReviewSplit } from "@/components/review-split";
import { ReviewDialog } from "@/components/review-dialog";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { RewardSummary } from "@/components/reward-summary";
import { msg, getLocale } from "@/lib/i18n";
import { ContractInfo } from "./contract-info";
import { DecisionForm, DeliveryInfo } from "./rewards-panel";
import type { Order } from "./rewards-api";
import type { QueueItem } from "@/modules/approval/api";
import { isSaved, write } from "./api";
import "./exchange.css";

export function ApprovalOrder({
  item,
  canHandle,
  status,
  user,
  csrf,
  close,
  done,
}: {
  item: QueueItem;
  canHandle: boolean;
  status: string;
  user: string;
  csrf: string;
  close: () => void;
  done: () => void;
}) {
  const [decision, setDecision] = useState<{
    order: Order;
    state: "cancelled" | "pending";
  } | null>(null);
  const [reverting, setReverting] = useState(false);
  const order = item.payload as Order & {
    history?: { action: string; note: string; created_at: string }[];
  };
  if ((reverting && (!canHandle || !item.actions.includes("revert_cancel_review"))) ||
      (decision && (!canHandle || !item.actions.includes(decision.state) || decision.order.version !== order.version)))
    return (
      <ReviewDialog title={msg("审批详情")} close={close}>
        <p role="alert">{msg("操作已失效，请刷新后重试")}</p>
      </ReviewDialog>
    );
  if (reverting)
    return <RevertCancellation order={order} csrf={csrf} close={() => setReverting(false)} done={done} />;
  if (decision)
    return (
      <DecisionForm
        csrf={csrf}
        decision={decision}
        close={() => setDecision(null)}
        done={done}
      />
    );
  return (
    <ReviewDialog
      title={msg("兑换记录")}
      section="exchange"
      split
      recipient={order.recipient_name || item.recipient || "—"}
      close={close}
      footer={
        canHandle && item.actions.includes("revert_cancel_review") ? (
          <Button variant="outline" onClick={() => setReverting(true)}>{msg("回退审批")}</Button>
        ) : canHandle && item.state === "cancel_requested" ? (
          <>
            {item.actions.includes("pending") && <Button
              variant="outline"
              data-action="reject"
              onClick={() => setDecision({ order, state: "pending" })}
            >
              {msg("驳回取消")}
            </Button>}
            {item.actions.includes("cancelled") && <Button onClick={() => setDecision({ order, state: "cancelled" })}>
              {msg("同意取消")}
            </Button>}
          </>
        ) : undefined
      }
    >
      <ReviewSplit
        summary={<>
          <strong>{order.name}</strong>
          <dl className="review-detail-facts">
            <div><dt>{msg("兑换数量")}</dt><dd>{msg("{0} 份", (order.units ?? 1).toLocaleString(getLocale()))}</dd></div>
            {Number.isFinite(order.coins_minor) && (
              <div className="is-award"><dt>{msg("果壳币")}</dt><dd>{(order.coins_minor / 100).toLocaleString(getLocale())}</dd></div>
            )}
          </dl>
          {order.note && <p>{order.note}</p>}
        </>}
        history={[
          ...(order.history?.length ? order.history.map(h => ({
            label: h.action === "delivery" ? msg("系统核验") : h.note || msg("提交申请"),
            at: h.created_at,
          })) : [{ label: msg("提交申请"), at: order.created_at }]),
          { label: status },
        ]}
        tabs={[
          { id: "contract", label: msg("发放合同"), icon: ClipboardCheck, content: (
            <div className="approval-order review-detail">
              <DeliveryInfo order={order} copyReference={false} />
              {order.state === "pending" && canHandle && (
                <ContractInfo
                  csrf={csrf}
                  order={order}
                  user={user}
                  close={close}
                  embedded
                />
              )}
            </div>
          ) },
          ...(order.content ? [{
            id: "items", label: msg("发放清单"), icon: PackageCheck, content: <RewardSummary rewards={order.content} />,
          }] : []),
        ]}
      />
    </ReviewDialog>
  );
}

function RevertCancellation({order, csrf, close, done}: {order: Order; csrf: string; close: () => void; done: () => void}) {
  const [note, setNote] = useState("");
  const [key] = useState(() => crypto.randomUUID());
  const mutation = useMutation({
    mutationFn: () => write(`/rewards/orders/${order.id}`, csrf, {
      version: order.version, request_key: key, state: "revert_cancel_review", note,
    }, isSaved),
    onSuccess: done,
  });
  return <ReviewDialog decision section="exchange" recipient={order.recipient_name} title={msg("回退审批")} close={close} busy={mutation.isPending} footer={<>
    <Button variant="outline" onClick={close}>{msg("取消")}</Button>
    <Button disabled={!note.trim() || mutation.isPending} onClick={() => mutation.mutate()}>{msg("确认回退")}</Button>
  </>}>
    <label>{msg("回退原因")}<FormTextArea value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></label>
    {mutation.isError && <p role="alert">{msg("操作失败，请刷新后重试")}</p>}
  </ReviewDialog>;
}
