import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { auditGraph } from "./gitnexus-graph.mjs";
import { checkImpact, checkStatus, runner } from "./gitnexus.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const meta = {
  repoPath: root,
  storagePath: path.join(root, ".gitnexus"),
  indexedAt: "2026-12-01T00:00:00Z",
  lastCommit: "test-head",
};
const current = {
  repository: root,
  status: "up-to-date",
  index: {
    commit: meta.lastCommit,
    indexedAt: meta.indexedAt,
    runnerIdentityStatus: "current",
    incompleteReasons: [],
  },
  current: { commit: meta.lastCommit },
  contentDrift: { status: "current", coveredFiles: 2 },
};

test("reject missing installation and metadata from a different checkout", () => {
  assert.throws(() => runner(undefined, {}), /GITNEXUS_CLI/);
  assert.throws(
    () => runner({ ...meta, repoPath: path.dirname(root) }, {}),
    /其他工作区/,
  );
});

test("require current checkout, HEAD, analyzer and working files", () => {
  checkStatus(current, meta, meta.lastCommit);
  for (const change of [
    { repository: path.dirname(root) },
    { current: { commit: "new-head" } },
    { status: "stale" },
    { contentDrift: { status: "drifted", coveredFiles: 2 } },
    {
      index: {
        ...current.index,
        incompleteReasons: ["incremental-in-progress"],
      },
    },
    { index: { ...current.index, runnerIdentityStatus: "stale-or-unknown" } },
  ]) {
    assert.throws(() =>
      checkStatus({ ...current, ...change }, meta, meta.lastCommit),
    );
  }
});

const labels = ["File", "Function", "Property", "Section", "Method"];
const stats = { files: 2, nodes: 10, edges: 9 };
function graph(overrides = {}) {
  return async (statement) => {
    if (statement.startsWith("CALL show_tables"))
      return labels.map((name) => ({ name, type: "NODE" }));
    if (statement.includes("CodeRelation")) return [{ total: 9n }];
    const [, name] = statement.match(/n:`(\w+)`/);
    return [{ total: 2n, ids: 2n, emptyIds: 0n, ...overrides[name] }];
  };
}

test("verify every node type and cross-check the graph against metadata", async () => {
  assert.deepEqual(await auditGraph(graph(), stats), {
    nodes: 10,
    edges: 9,
    functions: 2,
  });
  for (const field of ["nodes", "files", "edges"])
    await assert.rejects(
      auditGraph(graph(), { ...stats, [field]: 99 }),
      /元数据/,
    );
  await assert.rejects(
    auditGraph(graph({ Function: { total: 0n, ids: 0n } }), stats),
    /缺少 Function/,
  );
});

test("detect a single blank ID even when distinct, and duplicates outside Function", async () => {
  await assert.rejects(
    auditGraph(graph({ Function: { emptyIds: 1n } }), stats),
    /Function/,
  );
  await assert.rejects(
    auditGraph(graph({ Method: { ids: 1n } }), stats),
    /Method/,
  );
  await assert.rejects(
    auditGraph(graph({ Property: { ids: 1n, emptyIds: 2n } }), stats),
    /Property/,
  );
  await assert.rejects(
    auditGraph(graph({ Section: { emptyIds: null } }), stats),
    /Section/,
  );
});

test("accept a high risk rating, reject unknown, partial or mismatched impact", () => {
  const impact = {
    target: { id: "Function:web/e2e/dialog-layout.ts:captureDialogLayout" },
    risk: "HIGH",
    summary: { direct: 2 },
  };
  checkImpact(impact);
  for (const change of [
    { risk: "UNKNOWN" },
    { target: { id: "" } },
    { summary: { direct: 0 } },
    { partial: true },
    { pagination: { truncated: true } },
  ]) {
    assert.throws(() => checkImpact({ ...impact, ...change }), /上游查询/);
  }
});
