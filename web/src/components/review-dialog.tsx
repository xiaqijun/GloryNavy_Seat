import { Button } from "@/components/ui/button";
import { useContext, type ComponentProps } from "react";
import {
  Banknote, ChevronLeft, ChevronRight, ClipboardCheck, Gift, Layers3,
  PackageCheck, Rocket, Shield, UserRound, UserRoundCheck, Clock3,
} from "lucide-react";
import { getLocale, msg } from "@/lib/i18n";
import { ReviewAside, ReviewContext, type ReviewInfo } from "./review-context";
import { Modal } from "./ui/dialog";
import "./review-dialog.css";

const marks = {
  loss: Shield, capital: Rocket, welfare: Gift, loan: Banknote,
  exchange: PackageCheck, settlement: Layers3, other: ClipboardCheck,
};

function ReviewIdentity({ applicant, recipient, submittedAt }: Pick<ReviewInfo, "applicant" | "recipient" | "submittedAt">) {
  const date = submittedAt && Number.isFinite(Date.parse(submittedAt)) ? new Date(submittedAt) : null;
  if (!applicant && !recipient && !date) return null;
  return (
    <dl className="rv-identity">
      {applicant && (
        <div className="rv-applicant">
          <dt><UserRound aria-hidden="true" />{msg("申请人")}</dt>
          <dd>{applicant}</dd>
        </div>
      )}
      {recipient && (
        <div className="rv-recipient">
          <dt><UserRoundCheck aria-hidden="true" />{msg("接收角色")}</dt>
          <dd>{recipient}</dd>
        </div>
      )}
      {date && (
        <div>
          <dt><Clock3 aria-hidden="true" />{msg("提交时间")}</dt>
          <dd><time dateTime={submittedAt}>{date.toLocaleString(getLocale(), {
            month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
          })}</time></dd>
        </div>
      )}
    </dl>
  );
}

export function ReviewDialog({
  record, lockStep, loss, section, decision, recipient, className, footer, children, split, ...props
}: ComponentProps<typeof Modal> & {
  record?: ReviewInfo;
  lockStep?: boolean;
  loss?: boolean;
  section?: keyof typeof marks;
  decision?: boolean;
  recipient?: string;
  split?: boolean;
}) {
  const current = useContext(ReviewContext);
  const info = record ?? current;
  // Personal records use the same source forms without the approval context.
  if (!info) return <Modal {...props} className={className} footer={footer}>{children}</Modal>;

  const { kind, number, status, state, position, total, step } = info;
  const queue = !!current || section === "settlement";
  const category = loss ? "loss" : section ?? "other";
  const Mark = decision ? ClipboardCheck : marks[category];
  const columns = queue && split && !decision;
  const identity = queue && (
    <ReviewIdentity
      applicant={info.applicant}
      recipient={recipient ?? info.recipient}
      submittedAt={decision ? undefined : info.submittedAt}
    />
  );
  const navigation = step &&
    position != null &&
    position >= 0 &&
    total != null &&
    total > 1 &&
    !lockStep &&
    !decision && (
      <nav className="rv-pager" aria-label={msg("本页同类申请")}>
        <Button
          variant="ghost"
          size="icon"
          type="button"
          aria-label={msg("上一份申请")}
          disabled={!!props.busy || position === 0}
          onClick={() => step(-1)}
        >
          <ChevronLeft size={16} />
        </Button>
        <span>
          {position + 1} / {total}
        </span>
        <Button
          variant="ghost"
          size="icon"
          type="button"
          aria-label={msg("下一份申请")}
          disabled={!!props.busy || position + 1 === total}
          onClick={() => step(1)}
        >
          <ChevronRight size={16} />
        </Button>
      </nav>
    );
  return (
    <Modal
      {...props}
      className={[
        "rv-dialog", loss && "rv-loss", className,
        queue && "rv-review", queue && `rv-type-${category}`,
        queue && decision && "rv-confirm",
        columns && "rv-split",
      ].filter(Boolean).join(" ")}
      title={decision ? props.title : kind}
      titleExtra={
        <>
          {queue && !columns && <Mark className="rv-mark" size={20} aria-hidden="true" />}
          <small>{decision && kind !== props.title && <>{kind} · </>}#{number}</small>
          <span className="rv-status" data-state={state}>{status}</span>
        </>
      }
      footer={
        navigation || footer || columns ? (
          <>
            {navigation}
            {footer && <div className="rv-actions">{footer}</div>}
            {columns && !footer && <Button variant="outline" type="button" onClick={props.close} disabled={props.busy}>{msg("关闭")}</Button>}
          </>
        ) : undefined
      }
    >
      {columns ? (
        <ReviewAside.Provider key={number} value={identity}>{children}</ReviewAside.Provider>
      ) : <>{identity}{children}</>}
    </Modal>
  );
}
