import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import { frontendModules } from "@/app/modules";
import { selectPages } from "@/app/module-registry";
import { mayOpen } from "./live/access";
import { memberNavigation } from "./navigation";
import { ServiceDirectory } from "./shell";

// Use the live module catalog. Archived design samples intentionally omit requests.
const enabled = frontendModules.map(({ id, apiVersion }) => ({
  id,
  version: "test",
  api_version: apiVersion,
}));

it.each([false, true])(
  "places personal requests before the separately gated review queue (reviewer: %s)",
  (reviewer) => {
    const pages = selectPages(frontendModules, enabled);
    const nav = memberNavigation(
      pages.filter((p) => mayOpen(p, undefined, reviewer)),
    );
    expect(nav.top.map((p) => p.path)).toEqual(
      reviewer
        ? ["/workspace", "/requests", "/approvals"]
        : ["/workspace", "/requests"],
    );
    expect(nav.byPath.get("/requests")?.id).toBe("system.requests");
  },
);

it.each([false, true])(
  "links to the request centre once in mobile services (benefits available: %s)",
  (benefits) => {
    const catalog = enabled.filter((m) => benefits || m.id === "system");
    const pages = selectPages(frontendModules, catalog);
    const nav = memberNavigation(
      pages.filter((p) => mayOpen(p, undefined, false)),
    );
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ServiceDirectory nav={nav} query="" onQuery={() => {}} />
      </MemoryRouter>,
    );
    expect(html.match(/href="\/requests"/g)).toHaveLength(1);
    expect(html).not.toContain('href="/approvals"');
  },
);
