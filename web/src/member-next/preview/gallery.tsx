import { useState } from "react";
import { msg } from "@/lib/i18n";
import { useToast } from "@/components/ui/toast-context";
import {
  Button,
  ConfirmDialog,
  Modal,
  Panel,
  Segments,
  Select,
  StateBlock,
  Status,
  TextField,
  type ViewState,
} from "../ui";
import { RecordList } from "./records";
import type { Sample } from "./examples";
import FeedbackType from "./feedback-type";
import { FormTextArea } from "@/components/ui/form-fields";
import { ActionExamples } from "./action-examples";
import { FieldExamples } from "./field-examples";

const pages = [
  { id: "records", label: msg("列表与表格") },
  { id: "forms", label: msg("表单与弹窗") },
  { id: "states", label: msg("反馈与状态") },
];
const types = [
  { value: "bug", label: msg("异常反馈") },
  { value: "feature", label: msg("功能需求") },
];
const cases: { id: ViewState; label: string; title: string }[] = [
  { id: "loading", label: msg("加载中"), title: msg("正在加载记录") },
  { id: "empty", label: msg("空数据"), title: msg("暂无记录") },
  { id: "error", label: msg("加载失败"), title: msg("读取失败，请重试") },
  { id: "denied", label: msg("无权限"), title: msg("当前身份无权查看该页面") },
];
function FormExamples() {
  const toast = useToast();
  const [edit, open] = useState(false),
    [discard, ask] = useState(false);
  const [title, setTitle] = useState(""),
    [kind, pick] = useState("bug"),
    [details, describe] = useState("");
  const [error, issue] = useState("");
  const reset = () => {
    setTitle("");
    describe("");
    pick("bug");
    issue("");
    open(false);
    ask(false);
  };
  const close = () =>
    title || details || kind !== "bug" ? ask(true) : reset();
  return (
    <Panel title={msg("意见反馈")}>
      <div className="mn-options">
        <FeedbackType options={types} value={kind} onChange={pick} />
        <Button onClick={() => open(true)}>{msg("提交反馈")}</Button>
        <Button
          variant="outline"
          onClick={() => toast.info(msg("仅演示，不会发送消息"))}
        >
          {msg("显示通知")}
        </Button>
        <Button disabled>{msg("正在处理")}</Button>
      </div>
      {edit && (
        <Modal
          title={msg("提交反馈")}
          close={close}
          footer={
            <>
              <Button variant="outline" onClick={close}>
                {msg("取消")}
              </Button>
              <Button type="submit" form="mn-feedback">
                {msg("模拟提交")}
              </Button>
            </>
          }
        >
          <form
            id="mn-feedback"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!title.trim()) {
                issue(msg("请填写标题"));
                e.currentTarget
                  .querySelector<HTMLInputElement>("input[required]")
                  ?.focus();
                return;
              }
              reset();
              toast.success(msg("已模拟提交反馈"));
            }}
          >
            <div className="mn-field">
              <span>{msg("反馈类型")}</span>
              <Select
                label={msg("反馈类型")}
                options={types}
                value={kind}
                onValueChange={pick}
              />
            </div>
            <TextField
              label={msg("标题")}
              value={title}
              required
              error={error}
              maxLength={80}
              onChange={(e) => {
                setTitle(e.target.value);
                issue("");
              }}
            />
            <label className="mn-field">
              {msg("详细描述")}
              <FormTextArea
                value={details}
                rows={4}
                maxLength={6000}
                onChange={(event) => describe(event.target.value)}
              />
            </label>
          </form>
        </Modal>
      )}
      {discard && (
        <ConfirmDialog
          title={msg("放弃未保存的修改？")}
          description={msg("关闭后将清空本次输入。")}
          confirmLabel={msg("放弃修改")}
          onClose={() => ask(false)}
          onConfirm={reset}
        />
      )}
    </Panel>
  );
}
function States() {
  const [state, set] = useState<ViewState>("loading");
  const toast = useToast();
  const current = cases.find((t) => t.id === state)!;
  return (
    <Panel title={msg("反馈与状态")}>
      <Segments
        label={msg("状态")}
        items={cases}
        value={state}
        onChange={set}
      />
      <StateBlock
        state={state}
        title={current.title}
        action={state === "error" ? msg("重试") : undefined}
        onAction={() => {
          set("empty");
          toast.success(msg("已刷新模拟记录"));
        }}
      />
      <div className="mn-options">
        <Status tone="gold">{msg("待审批")}</Status>
        <Status tone="iris">{msg("待发放")}</Status>
        <Status tone="mint">{msg("已完成")}</Status>
        <Status tone="rose">{msg("失败")}</Status>
      </div>
    </Panel>
  );
}
export function Gallery({ rows }: { rows: Sample[] }) {
  const [tab, select] = useState("records");
  return (
    <div className="mn-gallery">
      <Segments
        label={msg("组件库")}
        items={pages}
        value={tab}
        onChange={select}
      />
      {tab === "records" ? (
        <RecordList rows={rows} />
      ) : tab === "forms" ? (
        <>
          <FormExamples />
          <FieldExamples />
          <ActionExamples />
        </>
      ) : (
        <States />
      )}
    </div>
  );
}
