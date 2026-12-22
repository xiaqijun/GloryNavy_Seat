import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import { initializeLocale } from "@/lib/i18n";
import { initializeTheme } from "@/lib/theme";
import { MemberAntProvider } from "../ant-provider";
import { ToastProvider } from "../ui";
import { PreviewApp } from "./app";
import "../ui.css";
import "../shell.css";
import "./preview.css";

initializeLocale();
const stop = initializeTheme();
const root = createRoot(document.getElementById("root")!);
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    stop();
    root.unmount();
  });
root.render(
  <StrictMode>
    <HashRouter>
      <ToastProvider>
        <MemberAntProvider>
          <PreviewApp />
        </MemberAntProvider>
      </ToastProvider>
    </HashRouter>
  </StrictMode>,
);
