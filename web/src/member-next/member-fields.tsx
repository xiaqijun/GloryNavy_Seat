import { useImperativeHandle, useRef } from "react";
import Input, { type InputRef } from "antd/es/input";
import type { TextAreaRef } from "antd/es/input/TextArea";
import type {
  FormInputProps,
  FormTextAreaProps,
} from "@/components/ui/form-context";
import "./member-fields.css";

function invalid(value: FormInputProps["aria-invalid"]) {
  return value && value !== "false" ? "error" : undefined;
}

// A change of viewport must not replace a focused field, its IME session or
// the browser's date/decimal editor. Both layouts use the same native element.
export function MemberInput({ ref, className, ...props }: FormInputProps) {
  const control = useRef<InputRef>(null);
  useImperativeHandle(ref, () => control.current!.input!, []);
  return (
    <Input
      {...props}
      ref={control}
      status={invalid(props["aria-invalid"])}
      className={className ? "mn-input " + className : "mn-input"}
    />
  );
}

export function MemberTextArea({
  ref,
  className,
  ...props
}: FormTextAreaProps) {
  const control = useRef<TextAreaRef>(null);
  useImperativeHandle(
    ref,
    () => control.current!.resizableTextArea!.textArea,
    [],
  );
  return (
    <Input.TextArea
      {...props}
      ref={control}
      status={invalid(props["aria-invalid"])}
      className={className ? "mn-input " + className : "mn-input"}
    />
  );
}
