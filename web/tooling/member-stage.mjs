import { build } from "vite";
import { isAbsolute, join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";

// Only called by the opt-in Go test host. Keep the production entries unchanged.
const [, , dist, mode] = process.argv;
if (!dist || !isAbsolute(dist) || !["demo", "eve"].includes(mode)) {
  throw new Error("Start the stage via TestMemberStage");
}
const input = ["index.html", "member.html"];
if (mode === "demo") input.push("tooling/member-stage.html");
await build({
  logLevel: "error",
  build: { outDir: dist, emptyOutDir: false, rollupOptions: { input } },
});
for (const name of ["index.html", "member.html"]) {
  const path = join(dist, name);
  const html = await readFile(path, "utf8");
  await writeFile(
    path,
    html.replace("<title>", "<title>[SeAT 9.10 · " + mode.toUpperCase() + "] "),
  );
}
