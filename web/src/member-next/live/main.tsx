import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/query";
import { initializeLocale } from "@/lib/i18n";
import { initializeTheme } from "@/lib/theme";
import { PageBoundary } from "@/app/page-boundary";
import { MemberAntProvider } from "../ant-provider";
import { ToastProvider } from "../ui";
import { LiveApp } from "./app";
import "@/index.css";
import "@/components/ui/dialog.css";
import "../ui.css";
import "../shell.css";
import "./live.css";
import "./templates.css";
import "./service-alignment.css";
import "./training-alignment.css";
import "./admin-alignment.css";
import "./member-alignment.css";
import "./overlays.css";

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
    <QueryClientProvider client={queryClient}>
      <HashRouter>
        <ToastProvider>
          <PageBoundary>
            <MemberAntProvider>
              <LiveApp />
            </MemberAntProvider>
          </PageBoundary>
        </ToastProvider>
      </HashRouter>
    </QueryClientProvider>
  </StrictMode>,
);
