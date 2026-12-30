import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(import.meta.url);
const root = path.dirname(path.dirname(script));
const index = path.join(root, ".gitnexus");
const metadata = path.join(index, "meta.json");
const readMeta = () => JSON.parse(readFileSync(metadata, "utf8"));
const samePath = (a, b) => path.relative(a, b) === "";

// Use an existing installation only. The generated run.cjs can fall back to dlx/npx.
export function runner(meta, env = process.env) {
  const saved = meta?.runnerIdentity;
  if (!env.GITNEXUS_CLI && meta && !samePath(meta.repoPath, root))
    throw new Error("索引来自其他工作区，请指定本机 GITNEXUS_CLI 后完整重建");
  const entry = env.GITNEXUS_CLI || saved?.invokedArtifact?.path;
  const node =
    env.GITNEXUS_NODE ||
    (env.GITNEXUS_CLI
      ? process.execPath
      : saved?.runtime?.executablePath || process.execPath);
  if (!entry || !path.isAbsolute(entry) || !existsSync(entry))
    throw new Error(
      "找不到已安装的 GitNexus，请设置 GITNEXUS_CLI 指向 dist/cli/index.js",
    );
  if (!path.isAbsolute(node) || !existsSync(node))
    throw new Error(
      "找不到 GitNexus 使用的 Node，请设置 GITNEXUS_NODE 的绝对路径",
    );
  const cli = realpathSync(entry);
  // Only trust an in-tree executable when the user selected it explicitly.
  const recorded = [];
  if (!env.GITNEXUS_CLI) recorded.push(cli);
  if (!env.GITNEXUS_NODE && !env.GITNEXUS_CLI)
    recorded.push(realpathSync(node));
  for (const executable of recorded) {
    const rel = path.relative(root, executable);
    if (!path.isAbsolute(rel) && !rel.startsWith(".." + path.sep))
      throw new Error("请显式指定受信任的 GITNEXUS_CLI 和 GITNEXUS_NODE");
  }
  const pkg = path.resolve(path.dirname(cli), "../..");
  const manifest = JSON.parse(
    readFileSync(path.join(pkg, "package.json"), "utf8"),
  );
  if (
    manifest.name !== "gitnexus" ||
    !samePath(path.join(pkg, manifest.bin.gitnexus), cli)
  )
    throw new Error("GITNEXUS_CLI 与 GitNexus 包声明的入口不符");
  return { node: realpathSync(node), cli };
}

export function checkStatus(status, meta, head) {
  if (
    !samePath(status.repository, root) ||
    !samePath(meta.repoPath, root) ||
    !samePath(meta.storagePath, index)
  )
    throw new Error("GitNexus 索引不属于当前工作区");
  if (
    status.status !== "up-to-date" ||
    status.current?.commit !== head ||
    status.index?.commit !== head ||
    meta.lastCommit !== head ||
    status.index.indexedAt !== meta.indexedAt ||
    status.index.runnerIdentityStatus !== "current" ||
    status.index.incompleteReasons?.length !== 0 ||
    status.contentDrift?.status !== "current" ||
    !(status.contentDrift.coveredFiles > 0)
  )
    throw new Error(
      "提交、文件内容或分析器与索引不一致，请执行 npm run gitnexus:rebuild",
    );
}

const sample = "captureDialogLayout";
const source = "web/e2e/dialog-layout.ts";
export function checkImpact(result) {
  if (
    result.target?.id !== `Function:${source}:${sample}` ||
    !["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(result.risk) ||
    result.error ||
    result.partial ||
    result.pagination?.truncated ||
    !(result.summary?.direct > 0)
  )
    throw new Error(`${sample} 上游查询不完整或无法评级`);
}

export function maintain(action) {
  if (action !== "rebuild" && action !== "check")
    throw new Error("请选择 rebuild 或 check");
  const before = existsSync(metadata) ? readMeta() : undefined;
  if (action === "check" && !before)
    throw new Error("本仓库还没有索引，请先执行 npm run gitnexus:rebuild");
  const { node, cli } = runner(before);
  const env = { ...process.env, GITNEXUS_LBUG_EXTENSION_INSTALL: "load-only" };
  const bytes = before?.indexCoverage?.maxFileSizeBytes;
  if (!env.GITNEXUS_MAX_FILE_SIZE && bytes > 0)
    env.GITNEXUS_MAX_FILE_SIZE = String(Math.ceil(bytes / 1024));

  function run(command, args, capture = false) {
    const child = spawnSync(command, args, {
      cwd: root,
      env,
      windowsHide: true,
      encoding: "utf8",
      stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"],
    });
    if (child.error) throw child.error;
    if (child.status !== 0)
      throw new Error(
        `${path.basename(command)} 执行失败 (${child.signal || child.status})`,
      );
    return child.stdout?.trim();
  }
  const head = () => run("git", ["rev-parse", "--verify", "HEAD"], true);
  const commit = head();
  if (action === "rebuild") {
    console.log("重新解析源码并完整重建 GitNexus 索引…");
    run(node, [cli, "analyze", "--index-only", "--force", "--no-parse-cache"]);
  }

  const meta = readMeta();
  if (action === "rebuild" && meta.indexedAt === before?.indexedAt)
    throw new Error("索引时间未更新，无法确认本次重建");
  console.log("核对工作区、提交及索引覆盖文件…");
  const status = JSON.parse(run(node, [cli, "status", "--json"], true));
  checkStatus(status, meta, commit);
  // Read the graph with the CLI's own Node runtime and native driver.
  const totals = JSON.parse(
    run(
      node,
      [path.join(root, "scripts/gitnexus-graph.mjs"), cli, index],
      true,
    ),
  );
  console.log(
    `已核对 ${totals.nodes} 个节点（含 ${totals.functions} 个函数）、${totals.edges} 条关系`,
  );
  const result = JSON.parse(
    run(
      node,
      [
        cli,
        "impact",
        sample,
        "--file",
        source,
        "--repo",
        root,
        "--direction",
        "upstream",
        "--include-tests",
        "--summary-only",
      ],
      true,
    ),
  );
  checkImpact(result);
  if (head() !== commit || readMeta().indexedAt !== meta.indexedAt)
    throw new Error("检查期间提交或索引已变化，请重新检查");
  console.log(
    `${sample} 上游评级 ${result.risk}，直接调用方 ${result.summary.direct} 个`,
  );
  console.log(
    `GitNexus 检查通过，提交 ${commit}，覆盖 ${status.contentDrift.coveredFiles} 个文件`,
  );
}

if (import.meta.main) {
  try {
    maintain(process.argv[2]);
  } catch (error) {
    console.error("GitNexus 维护失败", error.message);
    process.exitCode = 1;
  }
}
