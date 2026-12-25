import { useId, useState } from "react";
import { flushSync } from "react-dom";
import { FormInput } from "@/components/ui/form-fields";
import { parseSecurityAmount } from "@/modules/loan/security-format";
import { minorText } from "./loan-rules";

export function CashField({
  label,
  raw,
  onChange,
  error,
  whole = false,
  disabled = false,
}: {
  label: string;
  raw: string;
  onChange: (s: string) => void;
  error?: string;
  whole?: boolean;
  disabled?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const id = useId();
  const minor = parseSecurityAmount(raw);
  const display = editing || minor === null ? raw : minorText(minor, true);
  return (
    <label className="ac-compose-field">
      <span>
        {label}
        <span aria-hidden="true" className="ac-required">
          *
        </span>
      </span>
      <FormInput
        inputMode={whole ? "numeric" : "decimal"}
        required
        disabled={disabled}
        aria-label={label}
        aria-invalid={!!error}
        aria-describedby={error ? id : undefined}
        maxLength={32}
        value={display}
        onBlur={() => setEditing(false)}
        onChange={(e) => {
          const input = e.currentTarget,
            value = input.value.trim();
          const inserted = (e.nativeEvent as InputEvent).data ?? "";
          // Only ungroup on the first edit. Reformatting on focus loses select-all.
          if (
            /[,，]/.test(value) &&
            ((display !== raw && !/[,，]/.test(inserted)) ||
              /^\d{1,3}(?:[,，]\d{3})+(?:\.\d{0,2})?$/.test(value))
          ) {
            const cursor = input.value
              .slice(0, input.selectionStart ?? input.value.length)
              .replaceAll(/[,，\s]/g, "").length;
            flushSync(() => {
              setEditing(true);
              onChange(value.replaceAll(/[,，]/g, ""));
            });
            input.setSelectionRange(cursor, cursor);
          } else {
            setEditing(true);
            onChange(value);
          }
        }}
      />
      {error && (
        <small role="alert" id={id}>
          {error}
        </small>
      )}
    </label>
  );
}
