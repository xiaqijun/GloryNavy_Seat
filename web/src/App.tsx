import { msg } from "@/lib/i18n";
import { lazy, Suspense, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { PageBoundary } from "@/app/page-boundary";
import PublicHome from "@/modules/system/landing-page";
import { PublicGuide } from "@/modules/system/public-guide";
import { publicRoute } from "@/lib/public-paths";
import { usePageMetadata } from "@/app/page-metadata";

// Only the reviewed, local introduction is public. Do not fetch the private
// module catalog or management context before entering the member application.
const MemberApp = lazy(() =>
  import.meta.env.SEAT_DUAL_ENTRY === true
    ? import("@/app/member-entry")
    : import("@/app/member-app"),
);

export default function App() {
  const location = useLocation();
  const route = publicRoute(location.pathname);
  usePageMetadata(route?.page);
  useEffect(() => {
    document.documentElement.dataset.appReady = "true";
    return () => {
      delete document.documentElement.dataset.appReady;
    };
  }, []);
  if (route) {
    return (
      <PageBoundary>
        {route.page === "home" ? <PublicHome /> : <PublicGuide page={route.page} />}
      </PageBoundary>
    );
  }
  return (
    <PageBoundary>
      <Suspense fallback={<p role="status">{msg("正在加载")}</p>}>
        <MemberApp />
      </Suspense>
    </PageBoundary>
  );
}
