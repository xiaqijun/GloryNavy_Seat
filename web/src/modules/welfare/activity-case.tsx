import { useContext, useState } from "react";
import { ReviewContext } from "@/components/review-context";
import { FileClock, Gift, Paperclip } from "lucide-react";
import { RewardSummary } from "@/components/reward-summary";
import { msg } from "@/lib/i18n";
import * as api from "./api";
import { FulfillmentSummary } from "./fulfillment-summary";
import "./activity-dialog.css";

export function ActivityScreenshot({ id, number }: { id: string; number: number }) {
  const [failed, setFailed] = useState(false);
  const src = `/api/v1/welfare/cases/${id}/images/${number}`;
  const label = msg("活动截图 {0}", number);
  return (
    <a href={src} target="_blank" rel="noreferrer">
      {failed ? (
        <span>
          {label} · {msg("截图加载失败")}
        </span>
      ) : (
        <img
          src={src}
          alt={label}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      )}
    </a>
  );
}

type Props = {
  item: api.Case;
  user: string;
  manage: boolean;
  history: { created_at: string; note: string }[];
  error?: string;
  compact: boolean;
};

export function ActivityCaseContent({
  item,
  user,
  manage,
  history,
  error,
  compact,
}: Props) {
  const review = useContext(ReviewContext);
  const d = item.detail;
  const count = d.image_count ?? 0;
  const contract =
    d.supporting_contract_id && d.supporting_contract_id !== "0"
      ? d.supporting_contract_id
      : null;
  const hasEvidence = !!(
    count ||
    contract ||
    d.description ||
    d.evidence ||
    d.receipt
  );
  const materials = hasEvidence && (
    <div className="act-material">
      {d.description && <p>{d.description}</p>}
      {d.evidence && d.evidence !== d.description && <p>{d.evidence}</p>}
      {d.receipt && (
        <p>
          {msg("交付凭证：")}
          {d.receipt}
        </p>
      )}
      {contract && (
        <div className="act-kv">
          <span>{msg("合同材料")}</span>
          <b>#{contract}</b>
        </div>
      )}
      {count > 0 && (
        <div className="act-images" aria-label={msg("活动截图")}>
          {Array.from({ length: count }, (_, i) => (
            <ActivityScreenshot
              key={item.id + ":" + i}
              id={item.id}
              number={i + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
  return (
    <div className="act-record">
      <section className="act-project">
        <h3>
          <Gift size={18} aria-hidden="true" />
          {api.caseLabel(item)}
          {compact && !review && <small>#{item.id}</small>}
        </h3>
        {!review && (
          <div className="act-kv">
            <span>{msg("领取角色")}</span>
            <b>{d.character_name || "—"}</b>
          </div>
        )}
        {!compact && !review && (
          <div className="act-kv">
            <span>{msg("提交时间")}</span>
            <time dateTime={item.created_at}>{api.date(item.created_at)}</time>
          </div>
        )}
        <RewardSummary rewards={d.rewards} compact={!review} />
      </section>
      {materials &&
        (compact ? (
          <details>
            <summary>
              <Paperclip size={15} />
              {msg("证明材料")}
            </summary>
            {materials}
          </details>
        ) : (
          <section>
            <h3>
              <Paperclip size={16} />
              {msg("证明材料")}
            </h3>
            {materials}
          </section>
        ))}
      {compact && d.cancellation && item.state !== "cancel_requested" && (
        <p>
          {msg("取消原因")} · {d.cancellation.reason}
        </p>
      )}
      <FulfillmentSummary item={item} user={user} manage={manage} />
      {!compact && history.length > 0 && (review ? (
        <details>
          <summary>{msg("处理记录")}</summary>
          {history.map((entry, i) => (
            <div className="welfare-audit" key={i}>
              <time dateTime={entry.created_at}>{api.date(entry.created_at)}</time>
              <p>{entry.note || msg("提交申请")}</p>
            </div>
          ))}
        </details>
      ) : (
        <section>
          <h3>
            <FileClock size={16} />
            {msg("处理记录")}
          </h3>
          {history.map((entry, i) => (
            <div className="act-kv" key={i}>
              <span>{entry.note || msg("提交申请")}</span>
              <time dateTime={entry.created_at}>
                {api.date(entry.created_at)}
              </time>
            </div>
          ))}
        </section>
      ))}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
