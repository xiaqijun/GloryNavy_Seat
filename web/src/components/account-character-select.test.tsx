import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  AccountCharacterSelect,
  type AccountCharacterOption,
} from "./account-character-select";
import { SelectControl, type SelectControlProps } from "./ui/select-context";

const first = {
  id: "101",
  name: "Pilot 101",
  account_id: "one",
  nickname: "A",
};
const second = {
  id: "202",
  name: "Pilot 202",
  account_id: "two",
  nickname: "B",
};
const alt = { ...second, id: "203", name: "Pilot 203" };

function render(characters: AccountCharacterOption[], value: string) {
  const fields: SelectControlProps[] = [];
  const onChange = vi.fn();
  const html = renderToStaticMarkup(
    <SelectControl.Provider
      value={(field) => {
        fields.push(field);
        return null;
      }}
    >
      <AccountCharacterSelect
        label="Pilot"
        characters={characters}
        value={value}
        autoFocus
        onChange={onChange}
      />
    </SelectControl.Provider>,
  );
  return { fields, onChange, html };
}

describe("member account and character selection", () => {
  it("changes to the first character of the chosen account, never an account id", () => {
    const {
      fields: [account, role],
      onChange,
    } = render([first, second, alt], "203");
    expect(account.value).toBe("two");
    expect(account.options.map((o) => o.value)).toEqual(["one", "two"]);
    expect(role).toMatchObject({
      autoFocus: true,
      required: true,
      value: "203",
    });
    expect(role.options.map((o) => o.value)).toEqual(["202", "203"]);
    expect(onChange).not.toHaveBeenCalled();
    account.onValueChange("one");
    account.onValueChange("two");
    role.onValueChange("203");
    account.onValueChange("stale");
    expect(onChange.mock.calls).toEqual([["101"], ["202"], ["203"]]);
  });

  it("uses a single searchable field for a long character list", () => {
    const people = Array.from({ length: 9 }, (_, i) => ({
      ...first,
      id: String(101 + i),
    }));
    const { fields, onChange } = render(people, "stale");
    expect(fields).toHaveLength(1);
    expect(fields[0]).toMatchObject({
      label: "Pilot",
      value: "101",
      searchable: true,
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("retains native required validation for missing options and outside the member provider", () => {
    const empty = render([], "");
    expect(empty.fields).toHaveLength(0);
    expect(empty.html).toMatch(/<select[^>]*required/);
    const native = renderToStaticMarkup(
      <AccountCharacterSelect
        label="Pilot"
        characters={[first, second, alt]}
        value="203"
        onChange={vi.fn()}
      />,
    );
    expect(native.match(/<select[^>]*required/g)).toHaveLength(2);
    expect(native).toMatch(/<option value="203" selected/);
  });
});
