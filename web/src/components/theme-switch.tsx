import { ThemeSelect } from "@/components/ui/theme-select";
import { setThemePreference, useThemePreference } from "@/lib/theme";

export function ThemeSwitch() {
  const value = useThemePreference();
  return <ThemeSelect value={value} onChange={setThemePreference} />;
}
