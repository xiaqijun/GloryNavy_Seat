import { lazy, Suspense, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { msg } from "@/lib/i18n";
import { phoneQuery } from "../navigation";
import { Button } from "../ui";
import { useSelectTransition } from "../use-select-transition";

const DesktopSelect = lazy(async () => {
  const { default: Select } = await import("antd/es/select");
  return { default: Select<string> };
});
const MobilePicker = lazy(() => import("antd-mobile/es/components/picker"));

// Preselect a type outside the legacy dialog. Both controls use the same
// draft, so switching viewport or opening the dialog preserves the choice.
export default function FeedbackType({
  options,
  value,
  onChange,
}: {
  options: { label: string; value: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const [media] = useState(() => window.matchMedia(phoneQuery));
  const [phone, setPhone] = useState(media.matches);
  useEffect(() => {
    const update = () => setPhone(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [media]);
  const label = msg("反馈类型");
  const transitionName = useSelectTransition();
  return (
    <Suspense fallback={<Button disabled>{msg("加载中")}</Button>}>
      {phone ? (
        <MobilePicker
          title={label}
          columns={[options]}
          value={[value]}
          onConfirm={([next]) => {
            if (typeof next === "string") onChange(next);
          }}
        >
          {([item], { open }) => (
            <Button
              type="button"
              variant="outline"
              aria-label={label}
              onClick={open}
            >
              {item?.label}
              <ChevronDown size={16} aria-hidden />
            </Button>
          )}
        </MobilePicker>
      ) : (
        <DesktopSelect
          transitionName={transitionName}
          aria-label={label}
          style={{ minWidth: 164 }}
          value={value}
          options={options}
          onChange={onChange}
        />
      )}
    </Suspense>
  );
}
