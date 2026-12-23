import {
  ClipboardCheck, Coins, FileText, HandCoins, Package, Paperclip, ShieldCheck, Ship, Undo2,
} from "lucide-react";
import { ReviewSplit, type ReviewTab } from "@/components/review-split";
import { RewardSummary } from "@/components/reward-summary";
import { EveImage } from "@/components/eve-image";
import { getLocale, msg } from "@/lib/i18n";
import { ActivityScreenshot } from "./activity-case";
import { ApprovalFields } from "./approval-fields";
import { caseReviewSteps } from "./case-review-steps";
import { capitalAmount } from "./capital-api";
import { CapitalPurchaseEvidence } from "./capital-purchase-evidence";
import { DeliverySummary } from "./delivery-contracts";
import { FulfillmentSummary } from "./fulfillment-summary";
import { LossEvidence } from "./loss-browser";
import { BenefitFittings, BenefitSkills } from "./benefit-evidence";
import type { CaseApproval } from "./use-case-approval";
import * as api from "./api";
import "./benefit-review.css";

type Props = {
  item: api.Case;
  user: string;
  manage: boolean;
  approval?: CaseApproval;
  history: { created_at: string; action: string; note: string }[];
  error?: string;
};

function Evidence({ item }: { item: api.Case }) {
  const d = item.detail;
  const contract = d.supporting_contract_id || (!d.purchase && d.contract_id);
  const images = d.image_count ?? 0;
  return (
    <div className="benefit-proof">
      {contract && contract !== "0" && <p>{msg("合同 #")}{contract}</p>}
      {d.loss_evidence ? <LossEvidence loss={d.loss_evidence} /> :
        d.killmail_id && d.killmail_id !== "0" && <p>KM #{d.killmail_id}</p>}
      {images > 0 && (
        <div className="benefit-images" aria-label={msg("活动截图")}>
          {Array.from({ length: images }, (_, i) => (
            <ActivityScreenshot key={item.id + ":" + i} id={item.id} number={i + 1} />
          ))}
        </div>
      )}
      {d.receipt && <p>{msg("交付凭证：")}{d.receipt}</p>}
      {d.review_note && <p>{msg("审批意见")} · {d.review_note}</p>}
    </div>
  );
}

export function BenefitReview({ item, user, manage, history, approval, error }: Props) {
  const { detail: d, kind, state } = item;
  const capital = kind === "supercarrier" || kind === "titan";
  const packaged = kind.startsWith("growth_") || kind.startsWith("activity_");
  const coinsOnly = packaged && d.rewards && !d.rewards.isk_minor &&
    !d.rewards.fittings?.length && !d.rewards.items?.length;
  const delivery = (capital || packaged) && (
    ["approved", "executing", "cancel_requested"].includes(state) ||
    d.delivery || d.payment_status === "coins_credited"
  );
  const amount = capital ? capitalAmount(item) : item.award_minor;
  const hull = capital && d.purchase?.items.find(i => i.type_id === d.ship_type_id)?.name;
  const proof = d.receipt || d.review_note || d.image_count ||
    d.loss_evidence || (d.killmail_id && d.killmail_id !== "0") ||
    (d.supporting_contract_id && d.supporting_contract_id !== "0") ||
    (!capital && d.contract_id && d.contract_id !== "0");
  const tabs: ReviewTab[] = [];
  if (delivery) {
    const cancelling = state === "cancel_requested";
    const discrepancy = ["multiple_contracts", "mismatch", "issuer_unverified", "contract_claimed",
      "contract_unavailable", "waiting_items"].includes(d.payment_status || "");
    tabs.push({
      id: "delivery", icon: cancelling ? Undo2 : coinsOnly ? Coins : ClipboardCheck,
      label: cancelling ? msg("申请取消") : coinsOnly ? msg("果壳币") :
        discrepancy ? msg("核验差异") : d.delivery ? msg("合同详情") : msg("发放合同"),
      content: <div className="benefit-delivery">
        <FulfillmentSummary item={item} user={user} manage={manage} />
      </div>,
    });
  } else if (d.delivery) {
    tabs.push({
      id: "delivery", icon: ClipboardCheck, label: msg("合同详情"),
      content: <DeliverySummary contract={d.delivery.contract} recipient={d.character_name} isk={false} />,
    });
  }
  if (state !== "cancel_requested" && d.cancellation) {
    tabs.push({
      id: "cancellation", label: msg("申请取消"), icon: Undo2,
      content: <div className="benefit-proof">
        <p>{d.cancellation.reason}</p>
        <time dateTime={d.cancellation.requested_at}>{api.date(d.cancellation.requested_at)}</time>
        {d.cancellation.review_note && <p>{msg("审批意见")} · {d.cancellation.review_note}</p>}
      </div>,
    });
  }
  if (capital) {
    tabs.push({
      id: "purchase", icon: FileText, label: msg("购舰凭证"),
      content: <div className="benefit-purchase">
        <div><span>{msg("补贴比例")}</span>
          <strong>{api.capitalRate(kind, d.rule).toLocaleString(getLocale())}%</strong>
        </div>
        <CapitalPurchaseEvidence item={item} />
      </div>,
    });
  }
  if (d.skill_evidence) {
    tabs.push({
      id: "skills", icon: ShieldCheck, label: msg("技能要求"),
      content: <BenefitSkills evidence={d.skill_evidence} />,
    });
  }
  if (d.rewards?.fittings?.length) {
    tabs.push({
      id: "fittings", icon: Ship, label: msg("舰船配置"),
      content: <BenefitFittings fittings={d.rewards.fittings} />,
    });
  }
  if (proof) {
    tabs.push({ id: "proof", icon: Paperclip, label: msg("申请凭证"), content: <Evidence item={item} /> });
  }
  let summaryRewards = d.rewards;
  if (!tabs.length || (delivery && d.rewards?.items?.length)) {
    let manifest = d.rewards;
    summaryRewards = undefined;
    if (manifest && (manifest.items?.length || manifest.fittings?.length)) {
      // Keep currency beside the decision controls and list physical rewards only once.
      if (manifest.isk_minor || manifest.coins_minor) {
        summaryRewards = { ...manifest, items: [], fittings: [] };
      }
      manifest = { ...manifest, coins_minor: 0, isk_minor: 0 };
    }
    tabs.push({
      id: "manifest", icon: Package, label: d.rewards ? msg("发放清单") : msg("申请详情"),
      content: manifest ? <RewardSummary rewards={manifest} /> : <p>{msg("暂无申请凭证")}</p>,
    });
  }
  return (
    <ReviewSplit
      summary={<div className="benefit-summary">
        <h3>
          {capital && d.ship_type_id && d.ship_type_id !== "0"
            ? <EveImage kind="type" id={d.ship_type_id} variation="render" />
            : packaged ? <Package size={17} /> : <HandCoins size={17} />}
          {hull || api.caseLabel(item)}
        </h3>
        {summaryRewards && <RewardSummary rewards={summaryRewards} compact />}
        {(!packaged || !d.rewards) && (
          <div className="benefit-amount">
            <span>{capital && !item.award_minor ? msg("预计补贴") : msg("核准金额")}</span>
            <strong>{amount > 0 ? <>{api.money(amount)} <small>{kind === "grant" ? msg("币") : "ISK"}</small></> : "—"}</strong>
          </div>
        )}
        {capital && !d.purchase && ["submitted", "information", "external"].includes(state) &&
          <p role="alert">{msg("旧申请缺少购舰合同核验证据，请撤回后重新申请。")}</p>}
        {approval && <ApprovalFields kind={kind} approval={approval} showEstimate />}
        {error && <p role="alert">{error}</p>}
      </div>}
      history={caseReviewSteps(item, history)}
      tabs={tabs}
    />
  );
}
