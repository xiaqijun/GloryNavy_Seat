import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

// A primary-key lookup can succeed while a table scan reads empty IDs.
// Scan each node table separately, including types added by newer analyzers.
export async function auditGraph(query, stats) {
  const tables = await query("CALL show_tables() RETURN name, type");
  const counts = new Map();
  const invalid = [];
  for (const { name, type } of tables) {
    if (type !== "NODE" || name.startsWith("_")) continue;
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name) || counts.has(name))
      throw new Error(`无法检查节点表 ${name}`);
    const [row] = await query(
      "MATCH (n:`" +
        name +
        "`) RETURN count(n) AS total, " +
        "count(DISTINCT n.id) AS ids, " +
        "sum(CASE WHEN size(n.id) = 0 THEN 1 ELSE 0 END) AS emptyIds",
    );
    const total = Number(row.total);
    if (
      !Number.isSafeInteger(total) ||
      total < 0 ||
      Number(row.ids) !== total ||
      (total > 0 && (row.emptyIds == null || Number(row.emptyIds) !== 0))
    )
      invalid.push(
        `${name} 总数 ${total}，唯一 ID ${row.ids}，空 ID ${row.emptyIds}`,
      );
    counts.set(name, total);
  }
  if (invalid.length)
    throw new Error("节点 ID 异常，请完整重建索引\n" + invalid.join("\n"));
  for (const name of ["File", "Function", "Property", "Section"]) {
    if (!counts.get(name)) throw new Error(`索引缺少 ${name} 节点`);
  }
  const nodes = [...counts.values()].reduce((sum, value) => sum + value, 0);
  const [edges] = await query(
    "MATCH ()-[r:CodeRelation]->() RETURN count(r) AS total",
  );
  if (
    nodes !== stats.nodes ||
    counts.get("File") !== stats.files ||
    !(stats.edges > 0) ||
    Number(edges.total) !== stats.edges
  )
    throw new Error("图中节点、文件或关系总数与索引元数据不符");
  return { nodes, edges: stats.edges, functions: counts.get("Function") };
}

async function inspect(cli, directory) {
  const { Database, Connection } = createRequire(cli)("@ladybugdb/core");
  const meta = JSON.parse(
    readFileSync(path.join(directory, "meta.json"), "utf8"),
  );
  // Use a bounded buffer, compression off, read-only on.
  const db = new Database(
    path.join(directory, "lbug"),
    512 * 1024 ** 2,
    false,
    true,
    16 * 1024 ** 3,
  );
  const connection = new Connection(db, 2);
  try {
    const totals = await auditGraph(async (statement) => {
      const result = await connection.query(statement);
      try {
        return await result.getAll();
      } finally {
        result.close();
      }
    }, meta.stats);
    console.log(JSON.stringify(totals));
  } finally {
    await connection.close();
    await db.close();
  }
}

if (import.meta.main) {
  try {
    await inspect(process.argv[2], process.argv[3]);
  } catch (error) {
    console.error("索引完整性检查失败", error.message);
    process.exitCode = 1;
  }
}
