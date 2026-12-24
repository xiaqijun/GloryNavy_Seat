import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { Connect, Plugin } from "vite";
import { publicPaths } from "../src/lib/public-paths.ts";

// Canonicalize exact published aliases, never arbitrary extensionless routes.
const normalizePublicPath: Connect.NextHandleFunction = (
  request,
  response,
  next,
) => {
  if (request.method !== "GET" && request.method !== "HEAD") return next();
  const url = new URL(request.url ?? "/", "http://localhost");
  if (url.pathname === "/" && url.search === "?lang=en") {
    response.writeHead(301, { Location: "/en/" });
    return response.end();
  }
  const canonical = publicPaths.find(
    (path) =>
      url.pathname === path + "index.html" ||
      (path !== "/" && url.pathname === path.slice(0, -1)),
  );
  if (!canonical) return next();
  response.writeHead(301, { Location: canonical + url.search });
  response.end();
};

// Match the edge's public documents and private app shell in built artifacts.
export function publicPreview(): Plugin {
  return {
    name: "public-home-preview",
    configureServer(server) {
      server.middlewares.use(normalizePublicPath);
    },
    configurePreviewServer(server) {
      const root = resolve(
        server.config.root,
        server.config.environments.client.build.outDir,
      );
      server.middlewares.use(normalizePublicPath);
      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url ?? "/", "http://localhost");
        if (publicPaths.includes(url.pathname)) {
          const file = url.pathname.slice(1) + "index.html";
          if (!existsSync(resolve(root, file))) {
            response.statusCode = 404;
            return response.end();
          }
          request.url = "/" + file + url.search;
        } else if (
          !url.pathname.startsWith("/api/") &&
          (!/\.[^/]+$/.test(url.pathname) || url.pathname.endsWith(".html"))
        ) {
          response.setHeader("X-Robots-Tag", "noindex, nofollow");
          if (
            url.pathname !== "/member.html" ||
            !existsSync(resolve(root, "member.html"))
          )
            request.url = "/app.html" + url.search;
        }
        next();
      });
    },
  };
}
