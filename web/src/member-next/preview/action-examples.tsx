import { useId, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormChoice } from "@/components/ui/form-choice";
import { IconAction } from "@/components/ui/icon-action";
import { msg } from "@/lib/i18n";
import { Panel } from "../ui";

const initial = {
  enabled: true,
  review: true,
  delivery: false,
  channel: "eve",
};

export function ActionExamples() {
  const formId = useId();
  const [draft, setDraft] = useState(initial);
  const [saved, setSaved] = useState(false);
  const { enabled, review, delivery, channel } = draft;
  function change(patch: Partial<typeof initial>) {
    setDraft((current) => ({ ...current, ...patch }));
    setSaved(false);
  }
  return (
    <Panel title={msg("提醒")} className="mn-action-example">
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          setSaved(true);
        }}
      >
        <div className="mn-row">
          <FormChoice
            type="switch"
            checked={enabled}
            onChange={(enabled) => change({ enabled })}
          >
            {msg("启用推送")}
          </FormChoice>
          <IconAction label={msg("重置")} onClick={() => change(initial)}>
            <RotateCcw aria-hidden="true" size={16} />
          </IconAction>
        </div>
        <fieldset disabled={!enabled}>
          <legend>{msg("提醒类型")}</legend>
          <FormChoice
            type="checkbox"
            checked={review && delivery}
            indeterminate={review !== delivery}
            onChange={(all) => change({ review: all, delivery: all })}
          >
            {msg("全选")}
          </FormChoice>
          <FormChoice
            type="checkbox"
            checked={review}
            onChange={(review) => change({ review })}
          >
            {msg("待审批")}
          </FormChoice>
          <FormChoice
            type="checkbox"
            checked={delivery}
            onChange={(delivery) => change({ delivery })}
          >
            {msg("待发放")}
          </FormChoice>
        </fieldset>
        <fieldset disabled={!enabled}>
          <legend>{msg("提醒渠道")}</legend>
          <FormChoice
            type="radio"
            name="channel"
            value="eve"
            checked={channel === "eve"}
            onChange={() => change({ channel: "eve" })}
          >
            {msg("游戏内邮件")}
          </FormChoice>
          <FormChoice
            type="radio"
            name="channel"
            value="email"
            checked={channel === "email"}
            onChange={() => change({ channel: "email" })}
          >
            {msg("邮箱推送")}
          </FormChoice>
        </fieldset>
      </form>
      <div className="mn-row">
        <span role="status">{saved && msg("已保存")}</span>
        <Button
          type="submit"
          form={formId}
          disabled={enabled && !review && !delivery}
        >
          {msg("保存")}
        </Button>
      </div>
    </Panel>
  );
}
