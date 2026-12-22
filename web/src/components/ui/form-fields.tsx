import { useContext } from "react";
import {
  FormControl,
  type FormInputProps,
  type FormTextAreaProps,
} from "./form-context";

export function FormInput(props: FormInputProps) {
  const controls = useContext(FormControl);
  return controls ? <controls.Input {...props} /> : <input {...props} />;
}

export function FormTextArea(props: FormTextAreaProps) {
  const controls = useContext(FormControl);
  return controls ? <controls.TextArea {...props} /> : <textarea {...props} />;
}
