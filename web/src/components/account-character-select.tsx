import { msg } from "@/lib/i18n";
import { FormSelect } from "./ui/form-select";

export type AccountCharacterOption = {
  id: string;
  name: string;
  account_id?: string;
  nickname?: string;
  is_main?: boolean;
  corporation_id?: string;
};

function groupKey(character: AccountCharacterOption) {
  return character.account_id || character.nickname || "__account__";
}

function groupLabel(character: AccountCharacterOption) {
  return character.nickname?.trim() || msg("当前账号");
}

/** Select an account first only when the list spans multiple accounts. */
export function AccountCharacterSelect({
  label,
  characters,
  value,
  onChange,
  autoFocus = false,
  disabled = false,
}: {
  label: string;
  characters: AccountCharacterOption[];
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const selected = characters.find((character) => character.id === value);
  const groups = Array.from(
    new Map(
      characters.map((character) => [groupKey(character), character]),
    ).entries(),
  );
  const selectedKey = selected ? groupKey(selected) : groups[0]?.[0] || "";
  const visible = characters.filter(
    (character) => groupKey(character) === selectedKey,
  );
  const first = visible[0]?.id || "";
  const showAccount = groups.length > 1;
  const roleSelect = (
    <FormSelect
      required
      autoFocus={autoFocus}
      value={selected && selectedKey === groupKey(selected) ? value : first}
      onValueChange={onChange}
      disabled={disabled}
      label={showAccount ? `${label} · ${msg("角色")}` : label}
      placeholder={msg("请选择角色")}
      options={visible.map((character) => ({
        value: character.id,
        label:
          character.name + (character.is_main ? `（${msg("主角色")}）` : ""),
      }))}
    />
  );
  if (!showAccount) {
    return (
      <div className="account-character-select account-character-select-single">
        <label>
          {label}
          {roleSelect}
        </label>
      </div>
    );
  }
  return (
    <div className="account-character-select" role="group" aria-label={label}>
      <span className="account-character-select-title">{label}</span>
      <div className="account-character-select-fields">
        <label>
          {msg("昵称")}
          <FormSelect
            required
            value={selectedKey}
            onValueChange={(key) => {
              const next = characters.find(
                (character) => groupKey(character) === key,
              );
              if (next) onChange(next.id);
            }}
            disabled={disabled}
            label={`${label} · ${msg("昵称")}`}
            placeholder={msg("请选择昵称")}
            options={groups.map(([key, character]) => ({
              value: key,
              label: groupLabel(character),
            }))}
          />
        </label>
        <label>
          {msg("角色")}
          {roleSelect}
        </label>
      </div>
    </div>
  );
}
