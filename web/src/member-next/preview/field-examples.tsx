import { useState } from "react";
import { EditableChoice } from "@/components/ui/editable-choice";
import { msg } from "@/lib/i18n";
import { MultiChoice } from "../multi-choice";
import { Panel, TextField } from "../ui";

const corporations = [
  { value: "101", label: "Glory Navy" },
  { value: "102", label: "Glory Navy Academy" },
  { value: "103", label: "Northwind" },
];
const formations = [
  { key: "a", value: "Alpha", detail: "Harpy" },
  { key: "b", value: "Bravo", detail: "Scimitar" },
  { key: "c", value: "Charlie", detail: "Guardian" },
];

export function FieldExamples() {
  const [scope, setScope] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [key, setKey] = useState<string>();
  const [filter, setFilter] = useState("");
  return (
    <Panel title={msg("舰队公告")}>
      <div className="mn-example-fields">
        <div className="mn-field">
          <span>{msg("军团")}</span>
          <MultiChoice
            label={msg("军团")}
            value={scope}
            onValueChange={setScope}
            options={corporations}
            limit={100}
            limitMessage={msg("最多选择 100 个军团或联盟")}
            placeholder={msg("选择军团")}
          />
        </div>
        <EditableChoice
          label={msg("建制")}
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) setFilter("");
          }}
          value={text}
          maxLength={500}
          onChange={(next, item) => {
            setText(next);
            setKey(item?.key);
            setFilter(next.trim().toLowerCase());
          }}
          options={formations
            .filter((item) =>
              (item.value + " " + item.detail).toLowerCase().includes(filter),
            )
            .map((item) => ({ ...item, selected: key === item.key }))}
        />
        <TextField label={msg("开始时间")} type="datetime-local" />
        <TextField
          label={msg("PAP")}
          type="number"
          step="1"
          min="1"
          defaultValue="1"
        />
      </div>
    </Panel>
  );
}
