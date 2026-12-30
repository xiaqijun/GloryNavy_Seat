import { Copy } from "lucide-react";
import { FormChoice } from "@/components/ui/form-choice";
import { useToast } from "@/components/ui/toast-context";
import { Button, Select } from "@/member-next/ui";
import { money } from "./model";
import { assets, officers } from "./rules";
import { t } from "./copy";

export function Officer({
  value,
  change,
}: {
  value: string;
  change: (s: string) => void;
}) {
  const label = t("接收角色", "Recipient");
  return (
    <div className="ac-officer">
      <dt>{label}</dt>
      <dd>
        <Select
          label={label}
          value={value}
          onValueChange={change}
          options={officers.map((s) => ({ value: s, label: s }))}
        />
      </dd>
    </div>
  );
}
export function CopyRemark({ value }: { value: string }) {
  const toast = useToast();
  return (
    <Button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast.success(t("合同备注已复制", "Contract memo copied"));
        } catch {
          toast.error(
            t("请手动复制合同备注", "Copy the contract memo manually"),
          );
        }
      }}
    >
      <Copy size={15} />
      {t("复制合同备注", "Copy memo")}
    </Button>
  );
}
export function PledgePicker({
  choices,
  ids,
  change,
  total,
}: {
  choices: typeof assets;
  ids: string[];
  change: (ids: string[]) => void;
  total: number;
}) {
  return (
    <fieldset className="ac-assets">
      <legend>{t("抵押物品", "Collateral items")} *</legend>
      {choices.length === 0 ? (
        <p>{t("暂无可用物品", "No available items")}</p>
      ) : (
        choices.map((a) => (
          <FormChoice
            key={a.id}
            type="checkbox"
            checked={ids.includes(a.id)}
            onChange={(checked) =>
              change(checked ? [...ids, a.id] : ids.filter((id) => id !== a.id))
            }
          >
            {a.name}
          </FormChoice>
        ))
      )}
      <dl>
        <div>
          <dt>{t("物品估值", "Value")}</dt>
          <dd>{money(total, true)}</dd>
        </div>
        <div>
          <dt>{t("折算额度（80%）", "Eligible (80%)")}</dt>
          <dd>{money(Math.floor(total * 0.8), true)}</dd>
        </div>
      </dl>
    </fieldset>
  );
}
