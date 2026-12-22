import Checkbox from "antd/es/checkbox";
import Radio from "antd/es/radio";
import Switch from "antd/es/switch";
import type { ChoiceProps } from "@/components/ui/action-context";
import "./member-choice.css";

// Keep the same input and native radio group across viewport changes.
// The compact/table and long/contract layouts belong to the enclosing row.
export function MemberChoice(props: ChoiceProps) {
  const { checked, disabled, id, children, onChange, className } = props;
  const attrs = { id, checked, disabled, "aria-label": props["aria-label"] };
  const label = (className ? className + " " : "") + "mn-check";
  if (props.type === "switch") {
    const toggle = (
      <Switch {...attrs} className="mn-switch" onChange={onChange} />
    );
    return children ? (
      <label className={label + " mn-toggle"}>
        {toggle}
        <span>{children}</span>
      </label>
    ) : (
      toggle
    );
  }
  if (props.type === "radio") {
    return (
      <Radio
        {...attrs}
        name={props.name}
        value={props.value}
        className={label}
        onChange={(event) => onChange(event.target.checked)}
      >
        {children}
      </Radio>
    );
  }
  return (
    <Checkbox
      {...attrs}
      className={label}
      value={props.value}
      required={props.required}
      indeterminate={props.indeterminate}
      onChange={(event) => onChange(event.target.checked)}
    >
      {children}
    </Checkbox>
  );
}
