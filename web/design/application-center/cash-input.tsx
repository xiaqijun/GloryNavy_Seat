import { useState } from "react";
import { flushSync } from "react-dom";
import { FormInput } from "@/components/ui/form-fields";
import { getLocale } from "@/lib/i18n";
import { validCash } from "./rules";

// Edit plain digits so insertion, backspace and selection keep native caret behavior.
export function CashInput({
  value,
  onValue,
  invalid,
  describedBy,
}: {
  value: string;
  onValue: (s: string) => void;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [editing, setEditing] = useState(false);
  // Let the browser finish selecting the old value before removing separators.
  const display =
    !editing && validCash(value)
      ? Number(value).toLocaleString(getLocale())
      : value;
  return (
    <FormInput
      inputMode="numeric"
      required
      aria-invalid={!!invalid}
      aria-describedby={describedBy}
      value={display}
      onBlur={() => setEditing(false)}
      onChange={(e) => {
        const input = e.currentTarget;
        const raw = input.value.trim();
        const inserted = (e.nativeEvent as InputEvent).data ?? "";
        const editingGrouped = display !== value && !/[,，]/.test(inserted);
        if (raw.includes(",") || raw.includes("，")) {
          if (editingGrouped || /^\d{1,3}(?:[,，]\d{3})+$/.test(raw)) {
            const caret = input.value
              .slice(0, input.selectionStart ?? input.value.length)
              .replaceAll(/[,，\s]/g, "").length;
            flushSync(() => {
              setEditing(true);
              onValue(raw.replaceAll(/[,，]/g, ""));
            });
            input.setSelectionRange(caret, caret);
            return;
          }
        }
        setEditing(true);
        onValue(raw);
      }}
    />
  );
}
