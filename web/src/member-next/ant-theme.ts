import { useMemo, useSyncExternalStore } from "react";
import type { ThemeConfig } from "antd/es/config-provider";
import theme from "antd/es/theme";
import { useResolvedTheme } from "@/lib/theme";
import { phoneQuery } from "./navigation";

// Ant derives a palette and layout metrics in JS. Read the same resolved
// values as CSS controls, only when the theme or phone breakpoint changes.
function memberTokens(mode: "dark" | "light", phone: boolean): ThemeConfig {
  const root = getComputedStyle(document.documentElement);
  const value = (name: string) => root.getPropertyValue("--" + name).trim();
  const number = (name: string) => Number.parseFloat(value(name));
  const choice = {
    colorPrimary: value("option-ink"),
    colorPrimaryHover: value("option-ink"),
    colorWhite: value("primary-ink"),
    colorBorder: value("muted"),
  };
  return {
    algorithm: mode === "dark" ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      fontFamily: value("seat-font-sans"),
      fontSize: number("text-body"),
      fontSizeSM: number("text-small"),
      fontSizeLG: number("text-touch"),
      lineHeight: number("leading-body"),
      fontWeightStrong: number("weight-selected"),
      controlHeight: number("hit"),
      borderRadius: number("member-control"),
      borderRadiusSM: number("option-radius"),
      borderRadiusLG: number("menu-radius"),
      colorPrimary: value("primary"),
      colorPrimaryHover: value("primary-hover"),
      colorTextLightSolid: value("primary-ink"),
      colorText: value("foreground"),
      colorTextSecondary: value("muted"),
      colorTextPlaceholder: value("muted"),
      colorBgLayout: value("background"),
      colorBgContainer: value("card"),
      colorBgElevated: value("card"),
      colorBgMask: value("overlay"),
      colorBorder: value("border"),
      colorBorderSecondary: value("border"),
      colorInfo: value("info"),
      colorWarning: value("warning-text"),
      colorSuccess: value("success"),
      colorError: value("destructive"),
      controlItemBgHover: value("hover"),
      controlItemBgActive: value("selected"),
      boxShadowSecondary: value("pop-shadow"),
      motionDurationFast: value("motion-quick"),
      motionDurationMid: value("motion-standard"),
      motionEaseOut: value("motion-arrive"),
    },
    components: {
      Select: {
        fontSize: number(phone ? "text-touch" : "text-body"),
        optionFontSize: number("text-body"),
        optionHeight: number("hit"),
        optionPadding: value("option-padding"),
        optionActiveBg: value("hover"),
        optionSelectedColor: value("option-ink"),
        optionSelectedBg: value("option-bg"),
        optionSelectedFontWeight: number("weight-selected"),
        controlItemBgActiveHover: value("option-bg"),
        activeBorderColor: value("member-open-edge"),
        activeOutlineColor: "transparent",
        selectorBg: value("member-field"),
        colorBorder: value("member-edge"),
      },
      Button: { borderRadius: number("button-radius") },
      Checkbox: { ...choice, controlInteractiveSize: 18, borderRadiusSM: 4 },
      Radio: { ...choice, radioSize: 18, dotSize: 8 },
      Switch: {
        ...choice,
        handleBg: value("primary-ink"),
        colorTextQuaternary: value("muted"),
        colorTextTertiary: value("muted"),
      },
      Table: { headerBg: value("surface"), rowHoverBg: value("hover") },
      Segmented: {
        trackBg: value("surface"),
        itemSelectedBg: value("selected"),
        itemSelectedColor: value("primary"),
      },
    },
  };
}

function subscribePhone(notify: () => void) {
  const media = matchMedia(phoneQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

export function useMemberTheme() {
  const mode = useResolvedTheme();
  const phone = useSyncExternalStore(
    subscribePhone,
    () => matchMedia(phoneQuery).matches,
  );
  const config = useMemo(() => memberTokens(mode, phone), [mode, phone]);
  return { mode, config };
}
