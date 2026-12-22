import { createElement, useContext } from "react";
import { SelectControl, type SelectControlProps } from "./select-context";

// Form modules are also rendered without the member provider. Keep their
// native fields in that case, including the disabled placeholder and id.
export function FormSelect(props: SelectControlProps) {
  const Control = useContext(SelectControl);
  const {
    label,
    options,
    value,
    onValueChange,
    placeholder,
    required,
    disabled,
    autoFocus,
    id,
    searchable = options.length > 8,
  } = props;
  const missingRequiredOptions =
    required &&
    !disabled &&
    (!options.length || options.some((item) => !item.value));
  if (Control && !missingRequiredOptions) {
    return createElement(Control, { ...props, searchable });
  }
  return (
    <select
      id={id}
      autoFocus={autoFocus}
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
      required={required}
      disabled={disabled}
      aria-label={label}
    >
      {placeholder && (
        <option
          value={options.some((o) => o.value === value) ? "" : value}
          disabled
        >
          {placeholder}
        </option>
      )}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
