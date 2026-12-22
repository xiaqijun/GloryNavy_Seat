import { Button } from "@/components/ui/button";
import { useContext, useRef, useState } from "react";
import {
  Calculator,
  ChevronDown,
  Clock3,
  FileClock,
  MapPin,
  Package,
  Shield,
} from "lucide-react";
import { ReviewContext } from "@/components/review-context";
import { EveImage } from "@/components/eve-image";
import { getLocale, msg } from "@/lib/i18n";
import * as api from "./api";
import { BattleReportPanel, battleReportURL } from "./battle-report";
import { LossCombatAndItems } from "./loss-browser";
import { ValuationView } from "./valuation";
import { FulfillmentSummary } from "./fulfillment-summary";

type ReviewProps = {
  item: api.Case;
  policy?: api.Policy;
  corporation?: string;
  history: { created_at: string; note: string; action: string }[];
  csrf: string;
  user: string;
  manage: boolean;
  error?: string;
};

export function LossApproval({
  item,
  policy,
  corporation,
  csrf,
  user,
  manage,
  history,
  error,
}: ReviewProps) {
  const applicant = useContext(ReviewContext)?.applicant;
  const evidence = useRef<HTMLDetailsElement>(null);
  const d = item.detail;
  const loss = d.loss_evidence;
  const pvp = item.kind === "solo";
  const pending = ["submitted", "information", "external"].includes(item.state);
  const config = pending ? policy?.config : d.rule;
  const quote = d.valuation;
  const [pricing, showPricing] = useState(
    pvp && pending && quote?.state !== "ready",
  );
  const amount =
    pending && pvp
      ? quote?.state === "ready"
        ? quote.amount_minor
        : null
      : d.base_minor || null;
  // Use the same live policy, cap and rounding as the approval confirmation.
  const award = pending
    ? amount == null
      ? null
      : api.lossPreview(amount, config)
    : item.award_minor || null;
  const typeID = loss?.ship_type_id || d.ship_type_id;
  const km = loss?.id || d.killmail_id;
  const occurred = loss?.occurred_at || d.occurred_at;
  const rate = ((config?.loss_rate_bps ?? 10000) / 100).toLocaleString(
    getLocale(),
  );
  const pilot = d.character_name || applicant;
  const note = [d.description, d.evidence].filter(
    (s, i, a) => s && a.indexOf(s) === i,
  );
  const hasReport = pvp && !!battleReportURL(km);
  const parts = loss?.items ?? [];
  return (
    <div className="rv-loss-grid" data-split={!!loss || hasReport}>
      <section className="rv-overview" aria-label={msg("补损审查要点")}>
        <section className="rv-ship">
          <div className="rv-picture">
            {typeID && typeID !== "0" ? (
              <EveImage kind="type" id={typeID} variation="render" />
            ) : (
              <Shield size={32} />
            )}
          </div>
          <div>
            <h3>{loss?.ship_name || pilot || api.caseLabel(item)}</h3>
            <div className="rv-meta">
              {loss?.ship_name && pilot && <b>{pilot}</b>}
              {corporation && <span>{corporation}</span>}
            </div>
            <div className="rv-meta">
              {loss?.solar_system_name && (
                <span>
                  <MapPin size={14} />
                  {loss.solar_system_name}
                </span>
              )}
              {occurred && Number.isFinite(Date.parse(occurred)) && (
                <time dateTime={occurred}>
                  <Clock3 size={14} />
                  {api.date(occurred)}
                </time>
              )}
            </div>
          </div>
        </section>
        <section className="rv-section">
          <div className="rv-heading">
            <h3>
              <Calculator size={17} />
              {msg("补损核价")}
            </h3>
            {pvp && (
              <Button
                variant="link"
                type="button"
                aria-expanded={pricing}
                onClick={() => showPricing(!pricing)}
              >
                {msg("核价明细")}
                <ChevronDown size={14} />
              </Button>
            )}
          </div>
          <dl className="rv-pricing">
            <div>
              <dt>
                {pvp && (pending || d.pricing_mode === "automatic")
                  ? quote?.source === "purchase_contract"
                    ? msg("购舰合同核价")
                    : msg("市场中间价核价")
                  : msg("核价金额")}
              </dt>
              <dd>
                {amount != null
                  ? `${api.money(amount)} ISK`
                  : !pending
                    ? "—"
                    : pvp
                      ? msg(api.valuationStateMessage(quote?.state))
                      : msg("审核时确定")}
              </dd>
            </div>
            <div>
              <dt>{msg("补损比例")}</dt>
              <dd>{rate}%</dd>
            </div>
            {!!config?.loss_cap_minor && (
              <div>
                <dt>{msg("单笔上限")}</dt>
                <dd>{api.money(config.loss_cap_minor)} ISK</dd>
              </div>
            )}
            <div className="rv-amount">
              <dt>{pending ? msg("预计补损金额") : msg("核准金额")}</dt>
              <dd>
                {award == null ? (
                  "—"
                ) : (
                  <>
                    {api.money(award)} <small>ISK</small>
                  </>
                )}
              </dd>
            </div>
          </dl>
          {pricing && (
            <ValuationView
              item={item}
              csrf={csrf}
              refresh={pending && manage && user !== item.account_id}
              detailOnly
            />
          )}
        </section>
        {!pending && (
          <FulfillmentSummary item={item} user={user} manage={manage} />
        )}
      </section>
      <div className="rv-evidence">
        {hasReport && (
          <BattleReportPanel compare killmailID={km} caseID={item.id} />
        )}
        {loss && (
          <details ref={evidence} className="rv-equipment">
            <summary>
              <Package size={17} />
              {msg("随船装备与参战者")}
              <span>{msg("{0} 项", String(parts.length))}</span>
              <ChevronDown size={15} />
            </summary>
            <LossCombatAndItems loss={loss} />
          </details>
        )}
        {!loss && km && km !== "0" && <div className="rv-meta">KM #{km}</div>}
        {!!note.length && (
          <section className="rv-section rv-notes">
            <h3>{msg("申请说明")}</h3>
            {note.map((text) => (
              <p key={text}>{text}</p>
            ))}
          </section>
        )}
      </div>
      <section className="rv-section rv-activity">
        <h3>
          <FileClock size={17} />
          {msg("处理记录")}
        </h3>
        <ol>
          <li>
            <span>
              {msg("提交申请")}
              {applicant && <small>{applicant}</small>}
            </span>
            <time dateTime={item.created_at}>{api.date(item.created_at)}</time>
          </li>
          {history
            .filter((h) => h.action !== "submit" || h.note)
            .map((h, i) => (
              <li key={i}>
                <span>{h.note || api.states[h.action] || msg("处理记录")}</span>
                <time dateTime={h.created_at}>{api.date(h.created_at)}</time>
              </li>
            ))}
          <li>
            <span>{api.states[item.state]}</span>
          </li>
        </ol>
        {loss && (
          <Button
            variant="link"
            type="button"
            className="rv-km"
            onClick={() => {
              if (!evidence.current) return;
              evidence.current.open = true;
              evidence.current.scrollIntoView({ block: "nearest" });
              evidence.current
                .querySelector("summary")
                ?.focus({ preventScroll: true });
            }}
          >
            {msg("查看KM详情")} · #{loss.id}
          </Button>
        )}
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  );
}
