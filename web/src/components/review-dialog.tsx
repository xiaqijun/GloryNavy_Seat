import { Button } from "@/components/ui/button";
import { useContext, type ComponentProps } from "react";
import { ReviewContext, type ReviewInfo } from "./review-context";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { msg } from "@/lib/i18n";
import { Modal } from "./ui/dialog";
import "./review-dialog.css";

export function ReviewDialog({
  record,
  lockStep,
  loss,
  className,
  footer,
  children,
  ...props
}: ComponentProps<typeof Modal> & {
  record?: ReviewInfo;
  lockStep?: boolean;
  loss?: boolean;
}) {
  const current = useContext(ReviewContext);
  const info = record ?? current;
  // Source modules can also display a member's own records outside the queue.
  if (!info)
    return (
      <Modal {...props} className={className} footer={footer}>
        {children}
      </Modal>
    );

  const { kind, number, status, state, position, total, step } = info;
  const navigation = step &&
    position != null &&
    position >= 0 &&
    total != null &&
    total > 1 &&
    !lockStep && (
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
      className={`rv-dialog ${loss ? "rv-loss" : ""} ${className ?? ""}`}
      title={kind}
      titleExtra={
        <>
          <small>#{number}</small>
          <span className="rv-status" data-state={state}>
            {status}
          </span>
        </>
      }
      footer={
        navigation || footer ? (
          <>
            {navigation}
            {footer && <div className="rv-actions">{footer}</div>}
          </>
        ) : undefined
      }
    >
      {info.applicant && !loss && (
        <div className="rv-applicant">
          <span>{msg("申请人")}</span>
          <strong>{info.applicant}</strong>
        </div>
      )}
      {children}
    </Modal>
  );
}
