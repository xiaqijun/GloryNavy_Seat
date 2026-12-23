import { useContext, useState, type ReactNode } from "react";
import { FileClock, type LucideIcon } from "lucide-react";
import { Tabs } from "radix-ui";
import { getLocale, msg } from "@/lib/i18n";
import { ReviewAside } from "./review-context";
import "./review-split.css";

export type ReviewTab = {
  id: string;
  label: string;
  icon: LucideIcon;
  content: ReactNode;
};

type ReviewStep = { label: string; at?: string; detail?: ReactNode };

export function ReviewSplit({ summary, history, tabs, activeTab, onTabChange }: {
  summary: ReactNode;
  history: ReviewStep[];
  tabs: ReviewTab[];
  activeTab?: string;
  onTabChange?: (id: string) => void;
}) {
  const identity = useContext(ReviewAside);
  const [selected, select] = useState("");
  // A fresh detail may withdraw a tab (for example after a contract sync).
  const active = tabs.find(t => t.id === (activeTab ?? selected)) ?? tabs[0];
  const formatter = new Intl.DateTimeFormat(getLocale(), {
    month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  });
  return (
    <div className="rv-columns">
      <div className="rv-aside">
        {identity}
        <div className="rv-summary">{summary}</div>
        {history.length > 0 && (
          <section className="rv-steps">
            <h3><FileClock size={16} aria-hidden="true" />{msg("处理记录")}</h3>
            <ol>
              {history.slice().reverse().map(({ label, at, detail }, index) => (
                <li key={history.length - 1 - index}>
                  <span>{label}</span>
                  {at && Number.isFinite(Date.parse(at)) && (
                    <time dateTime={at}>{formatter.format(new Date(at))}</time>
                  )}
                  {detail}
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
      {active && (
        <Tabs.Root className="rv-tabs" value={active.id} onValueChange={id => {
          select(id);
          onTabChange?.(id);
        }}>
          <Tabs.List aria-label={msg("审批详情")} className="rv-tab-list">
            {tabs.map(({ id, label, icon: Icon }) => (
              <Tabs.Trigger type="button" value={id} key={id}>
                <Icon size={16} aria-hidden="true" />{label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          {tabs.map(({ id, content }) => (
            <Tabs.Content className="rv-tab-panel" key={id} value={id}>
              {content}
            </Tabs.Content>
          ))}
        </Tabs.Root>
      )}
    </div>
  );
}
