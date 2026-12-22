import { useLayoutEffect, type ReactNode } from "react";
import ConfigProvider from "antd/es/config-provider";
import enUS from "antd/es/locale/en_US";
import zhCN from "antd/es/locale/zh_CN";
import MobileConfigProvider from "antd-mobile/es/components/config-provider";
import mobileEn from "antd-mobile/es/locales/en-US";
import mobileZh from "antd-mobile/es/locales/zh-CN";
import { getLocale } from "@/lib/i18n";
import { FormControl } from "@/components/ui/form-context";
import { ActionControl } from "@/components/ui/action-context";
import { MemberChoice } from "./member-choice";
import { MemberInput, MemberTextArea } from "./member-fields";
import { MultiChoice } from "./multi-choice";
import { GridControl } from "@/components/ui/grid-context";
import { MemberGrid } from "./member-grid";
import { OverlayControl } from "@/components/ui/overlay-context";
import { MemberModal } from "./member-overlays";
import { Button } from "./basic-controls";
import { SelectControl } from "@/components/ui/select-context";
import { MemberSelect } from "./member-select";
import { useMemberTheme } from "./ant-theme";
// The full mobile reset would also change existing controls in this document.
import "antd-mobile/es/global/theme-default.css";
import "antd-mobile/es/global/theme-dark.css";
import "./ant-controls.css";

const actions = { Button, Choice: MemberChoice };
const grids = { Grid: MemberGrid };
const memberFields = {
  Input: MemberInput,
  TextArea: MemberTextArea,
  MultiChoice,
};
const memberOverlays = { Modal: MemberModal, Button };

export function MemberAntProvider({ children }: { children: ReactNode }) {
  const { mode, config } = useMemberTheme();
  const english = getLocale() === "en";
  useLayoutEffect(() => {
    // Mobile overlays are portaled to the document, outside the page shell.
    const root = document.documentElement;
    root.dataset.prefersColorScheme = mode;
    return () => {
      delete root.dataset.prefersColorScheme;
    };
  }, [mode]);

  return (
    <ConfigProvider
      locale={english ? enUS : zhCN}
      theme={config}
      button={{ autoInsertSpace: false }}
      wave={{ disabled: true }}
    >
      <MobileConfigProvider locale={english ? mobileEn : mobileZh}>
        <SelectControl.Provider value={MemberSelect}>
          <OverlayControl.Provider value={memberOverlays}>
            <GridControl.Provider value={grids}>
              <FormControl.Provider value={memberFields}>
                <ActionControl.Provider value={actions}>
                  {children}
                </ActionControl.Provider>
              </FormControl.Provider>
            </GridControl.Provider>
          </OverlayControl.Provider>
        </SelectControl.Provider>
      </MobileConfigProvider>
    </ConfigProvider>
  );
}
