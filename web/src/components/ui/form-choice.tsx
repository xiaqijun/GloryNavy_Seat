import { useContext } from "react";
import { ActionControl, type ChoiceProps } from "./action-context";

// Own the entire label. Both Ant controls render one themselves, so wrapping
// only the input would create two competing click targets and accessible names.
export function FormChoice(props: ChoiceProps) {
  const member = useContext(ActionControl);
  if (member) return <member.Choice {...props} />;
  const { checked, disabled, onChange, type, id, children, className } = props;
  return (
    <label className={className}>
      <input
        type={type === "radio" ? "radio" : "checkbox"}
        id={id}
        name={type === "radio" ? props.name : undefined}
        value={type !== "switch" ? props.value : undefined}
        required={type === "checkbox" && props.required}
        aria-label={props["aria-label"]}
        checked={checked}
        disabled={disabled}
        ref={
          type === "checkbox" && props.indeterminate !== undefined
            ? (node) => {
                if (node) node.indeterminate = !!props.indeterminate;
              }
            : undefined
        }
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      {children}
    </label>
  );
}
