import { useContext, useState } from "react";
import {
  Calculator, ChartNoAxesColumn, ChevronRight, CircleAlert, Clock3,
  FileText, MapPin, PackageCheck, Shield, Swords,
} from "lucide-react";
import { ReviewContext } from "@/components/review-context";
import { ReviewSplit, type ReviewTab } from "@/components/review-split";
import { EveImage } from "@/components/eve-image";
import { getLocale, msg } from "@/lib/i18n";
import * as api from "./api";
import { BattleReportPanel, battleReportURL } from "./battle-report";
import { LossMarket, LossReport } from "./loss-review-evidence";
import { ValuationView } from "./valuation";
import { FulfillmentSummary } from "./fulfillment-summary";
import { ApprovalFields } from "./approval-fields";
import type { CaseApproval } from "./use-case-approval";
import "./loss-review.css";

type ReviewProps = {
  item: api.Case;
  policy?: api.Policy;
  corporation?: string;
  history: { created_at: string; note: string; action: string }[];
  csrf: string;
  user: string;
  manage: boolean;
  error?: string;
  approval?: CaseApproval;
};

export function LossApproval({
  item, policy, corporation, csrf, user, manage, history, error, approval,
}: ReviewProps) {
  const review = useContext(ReviewContext);
  const [tab, setTab] = useState("");
  const [missing, setMissing] = useState(false);
  const d = item.detail;
  const loss = d.loss_evidence;
  const pvp = item.kind === "solo";
  const pending = ["submitted", "information", "external"].includes(item.state);
  const config = pending ? policy?.config : d.rule;
  const quote = d.valuation;
  const market = quote?.market;
  const gaps = new Set(market?.lines.filter(line => line.mid === null).map(line => line.type_id)).size;
  const amount = pending && pvp
    ? (quote?.state === "ready" ? quote.amount_minor : null)
    : d.base_minor || null;
  const award = !pending ? item.award_minor || null
    : approval ? approval.award || null
    : amount == null ? null : api.lossPreview(amount, config);
  const typeID = loss?.ship_type_id || d.ship_type_id;
  const km = loss?.id || d.killmail_id;
  const occurred = loss?.occurred_at || d.occurred_at;
  const rate = ((config?.loss_rate_bps ?? 10000) / 100).toLocaleString(getLocale());
  const note = [d.description, d.evidence].filter((s, i, a) => s && a.indexOf(s) === i);
  const notes = note.length > 0 && (
    <section className="loss-notes">
      <strong>{msg("申请说明")}</strong>
      {note.map(text => <p key={text}>{text}</p>)}
    </section>
  );

  const tabs: ReviewTab[] = [];
  if (d.delivery || ["approved", "executing", "cancel_requested"].includes(item.state)) {
    tabs.push({
      id: "contract", label: msg("合同发放"), icon: PackageCheck,
      content: <FulfillmentSummary item={item} user={user} manage={manage} />,
    });
  }
  if (pvp && battleReportURL(km)) {
    tabs.push({
      id: "battle", label: msg("战报摘要"), icon: ChartNoAxesColumn,
      content: <div className="loss-battle"><BattleReportPanel compare killmailID={km} caseID={item.id} /></div>,
    });
  }
  if (pvp) {
    // Keep the existing re-appraisal action and contract details. Market lines use the slot table below.
    const header = market && quote ? { ...item, detail: { ...d, valuation: { ...quote, market: undefined } } } : item;
    tabs.push({
      id: "price", label: msg("核价明细"), icon: Calculator,
      content: <div className="loss-prices">
        <ValuationView
          item={header} csrf={csrf}
          refresh={pending && manage && user !== item.account_id && !approval?.busy}
        />
        {market && <>
          <p className="welfare-valuation-meta">
            {market.complete ? msg("原价合计") : msg("已知小计")} {Number(market.totals.mid).toLocaleString(getLocale(), { maximumFractionDigits: 2 })} ISK
            {msg(" · 吉他 4-4 · {0}%", market.ratio_bps / 100)}
          </p>
          <LossMarket market={market} loss={loss} gaps={gaps} missing={missing} choose={setMissing} />
        </>}
      </div>,
    });
  }
  if (loss) {
    tabs.push({
      id: "km", label: msg("击毁报告"), icon: Swords,
      content: <LossReport loss={loss}>{notes}</LossReport>,
    });
  } else if (notes || !tabs.length || (km && km !== "0")) {
    tabs.push({
      id: "proof", label: msg("申请说明"), icon: FileText,
      content: <>{km && km !== "0" && <strong>KM #{km}</strong>}{notes || (!km || km === "0" ? "—" : null)}</>,
    });
  }

  const summary = (
    <section className="loss-summary" aria-label={msg("补损审查要点")}>
      <div className="loss-ship">
        {typeID && typeID !== "0" ? <EveImage kind="type" id={typeID} variation="render" /> : <Shield size={32} />}
        <div>
          <strong>{loss?.ship_name || api.caseLabel(item)}</strong>
          <div className="loss-meta">
            {!review && d.character_name && <span>{msg("接收角色")} {d.character_name}</span>}
            {corporation && <span>{corporation}</span>}
          </div>
          <div className="loss-meta">
            {loss?.solar_system_name && <span><MapPin size={13} />{loss.solar_system_name}</span>}
            {occurred && Number.isFinite(Date.parse(occurred)) && (
              <time dateTime={occurred}><Clock3 size={13} />{api.date(occurred)}</time>
            )}
          </div>
        </div>
      </div>
      <h3><Calculator size={16} />{msg("补损核价")}</h3>
      <dl>
        {(!approval?.editable || pvp) && <div>
          <dt>{pvp && (pending || d.pricing_mode === "automatic")
            ? (gaps ? msg("已计价小计") : msg("损失估值")) : msg("核价金额")}</dt>
          <dd>{amount !== null ? api.money(amount) + " ISK"
            : !pending ? "—" : pvp ? msg(api.valuationStateMessage(quote?.state)) : msg("审核时确定")}</dd>
        </div>}
        {pvp && gaps > 0 && <div><dt>
          <button type="button" className="loss-gaps" onClick={event => {
            const root = event.currentTarget.closest(".rv-columns");
            setTab("price");
            setMissing(true);
            requestAnimationFrame(() => {
              const selected = root?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
              selected?.focus({ preventScroll: true });
              const panel = root?.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])');
              if (panel) panel.scrollTop = 0;
              selected?.scrollIntoView({ block: "nearest" });
            });
          }}>
            <CircleAlert size={14} />{msg("{0} 种物品未计价", String(gaps))}<ChevronRight size={14} />
          </button>
        </dt></div>}
        <div><dt>{msg("补损比例")}</dt><dd>{rate}%</dd></div>
        {!!config?.loss_cap_minor && (amount == null || api.lossPreview(amount, { ...config, loss_cap_minor: 0 }) > config.loss_cap_minor) && (
          <div><dt>{msg("单笔上限")}</dt><dd>{api.money(config.loss_cap_minor)} ISK</dd></div>
        )}
        <div className="rv-amount" aria-live="polite">
          <dt>{!pending ? msg("核准金额") : approval?.manual ? msg("人工核损金额") : gaps ? msg("预计核损金额") : msg("核损金额")}</dt>
          <dd>{award == null ? "—" : <>{api.money(award)} <small>ISK</small></>}</dd>
        </div>
      </dl>
      {approval && <ApprovalFields kind={item.kind} approval={approval} />}
      {error && <p role="alert">{error}</p>}
    </section>
  );

  return (
    <ReviewSplit
      summary={summary}
      history={[
        { label: msg("提交申请"), at: item.created_at },
        ...history.filter(h => h.action !== "submit" || h.note).map(h => ({
          label: h.note || api.states[h.action] || msg("处理记录"), at: h.created_at,
        })),
        { label: api.states[item.state] || msg("处理记录") },
      ]}
      activeTab={tab || (pending && pvp && quote?.state !== "ready" ? "price" : undefined)}
      onTabChange={setTab}
      tabs={tabs}
    />
  );
}
