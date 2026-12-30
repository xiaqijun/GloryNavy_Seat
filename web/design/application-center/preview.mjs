import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { build, preview } from "vite";
import react from "@vitejs/plugin-react";

const root = fileURLToPath(new URL(".", import.meta.url));
const web = resolve(root, "../..");
const config = {
  configFile: false,
  envDir: false,
  root,
  resolve: { alias: { "@": resolve(web, "src") } },
  publicDir: resolve(web, "public"),
  plugins: [react()],
  build: {
    outDir: resolve(web, ".local/application-center-11-2"),
    emptyOutDir: false,
    chunkSizeWarningLimit: 3200,
  },
  preview: {
    host: "127.0.0.1",
    port: 5311,
    strictPort: true,
    headers: {
      "Content-Security-Policy":
        "connect-src 'self'; img-src 'self' data: blob:; frame-src 'self'; form-action 'none'; base-uri 'none'",
    },
  },
};
await build(config);
if (!process.argv.includes("--build-only")) {
  const server = await preview(config);
  server.printUrls();
}
