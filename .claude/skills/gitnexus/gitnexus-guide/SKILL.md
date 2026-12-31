---
name: gitnexus-guide
description: "Use when the user asks about GitNexus itself — available tools, how to query the knowledge graph, MCP resources, graph schema, or workflow reference. Examples: \"What GitNexus tools are available?\", \"How do I use GitNexus?\""
---

# GitNexus Guide

Quick reference for all GitNexus MCP tools, resources, and the knowledge graph schema.

## Always Start Here

> From the repository root, run `npm run gitnexus:check` to verify the existing index. If it is stale, missing or damaged and a refresh is authorized, use only `npm run gitnexus:rebuild` for a full rebuild with automatic checks. Let GitNexus [update this checkout's global entry](../gitnexus-cli/SKILL.md#global-registration). Never use incremental updates. If verification fails, report the failure and withhold affected ratings until the checks pass.

For code understanding, debugging, impact analysis, or refactoring, follow these steps.

1. [Select the workspace index](#select-the-workspace-index) before querying or reviewing a diff.
2. Open the linked file in this checkout. Use these local instructions for index maintenance and Cypher queries even when a global skill is handling the review.
3. **Follow the skill's workflow and checklist**

## Skills

| Task | Project reference |
| --- | --- |
| Explore unfamiliar code | [Exploration](../gitnexus-exploring/SKILL.md) |
| Check upstream dependencies or review a diff | [Impact analysis](../gitnexus-impact-analysis/SKILL.md) |
| Debug a failure or trace callers | [Debugging](../gitnexus-debugging/SKILL.md) and [Cypher caller query](../gitnexus-debugging/SKILL.md#trace-callers-with-cypher) |
| Rename, extract or split code | [Refactoring](../gitnexus-refactoring/SKILL.md) |
| Look up MCP parameters or graph fields | [Tools](#tools-reference) and [schema](#graph-schema) |
| Verify or rebuild the index | [Index maintenance](../gitnexus-cli/SKILL.md#index-maintenance) |

## Select the workspace index

1. Run `list_repos({})` and match the entry by absolute path. Check that `storagePath` points to this checkout's `.gitnexus` directory. The listing accepts pagination only. After a rebuild, [verify the global entry](../gitnexus-cli/SKILL.md#global-registration) against the local index and HEAD.
2. From the repository root, compare the following values. Allow for Windows path separators.

   ```sh
   git rev-parse --show-toplevel
   git rev-parse HEAD
   node -e "const {repoPath: root, branch: indexedBranch, lastCommit} = require('./.gitnexus/meta.json'); console.log({root, indexedBranch, lastCommit})"
   ```

3. Verify `root` matches the checkout and `lastCommit` matches HEAD. Run `npm run gitnexus:check` as described above. Use the index's `branch` label for `indexedBranch` and confirm it identifies the intended branch. If the label is missing, the checkout is ambiguous or verification fails, pause dependent checks and report the gap. Never guess the branch or fall back to an unscoped query.
4. Pass `repo: root, branch: indexedBranch` on every repository-scoped tool call, including rename previews and staged reviews. Recheck both values after changing branches, switching checkouts or rebuilding. In comparisons, `base_ref` selects the Git baseline independently of the index branch.

GitNexus 1.6.12 can cache a freshness warning for five seconds across calls to the same database. If an earlier unscoped call left a warning, wait for that interval and repeat the scoped read. If the warning persists, compare the registry entry, local index and HEAD before relying on the result. Preserve other registry entries, global skills, dependencies and MCP configuration.

## Tools Reference

| Example | Purpose |
| --- | --- |
| `query({repo: root, branch: indexedBranch, search_query: "captureDialogLayout"})` | Find related symbols and execution flows. |
| `context({repo: root, branch: indexedBranch, name: "captureDialogLayout", file_path: "web/e2e/dialog-layout.ts"})` | Inspect callers and callees for the exact symbol. |
| `impact({repo: root, branch: indexedBranch, target: "captureDialogLayout", direction: "upstream", includeTests: true})` | Report the returned `risk`, direct callers and affected processes before editing. |
| `detect_changes({repo: root, branch: indexedBranch, scope: "staged"})` | Before committing, compare the result with `git diff --cached` and report `summary.risk_level`. Repeat after restaging. |
| `rename({repo: root, branch: indexedBranch, symbol_name: "captureDialogLayout", new_name: "captureDialogLayoutPreview", dry_run: true})` | Preview a rename. Review edits before applying any authorized change. |
| `cypher({repo: root, branch: indexedBranch, statement: "MATCH (f:Function {name: 'captureDialogLayout'}) RETURN count(f) AS total"})` | Query the graph after checking the repository schema. |

Use the returned ratings for their respective scopes. Do not infer them from counts. Warn about HIGH or CRITICAL findings and follow the [impact review](../gitnexus-impact-analysis/SKILL.md#interpreting-risk) for incomplete or unknown results. The default change check covers only unstaged edits.

## Resources Reference

Use these resources for navigation after matching the checkout. Verify freshness with `npm run gitnexus:check`.

| Resource                                       | Content                                   |
| ---------------------------------------------- | ----------------------------------------- |
| `gitnexus://repo/{name}/context`               | Stats and registry status                 |
| `gitnexus://repo/{name}/clusters`              | All functional areas with cohesion scores |
| `gitnexus://repo/{name}/cluster/{clusterName}` | Area members                              |
| `gitnexus://repo/{name}/processes`             | All execution flows                       |
| `gitnexus://repo/{name}/process/{processName}` | Step-by-step trace                        |
| `gitnexus://repo/{name}/schema`                | Graph schema for Cypher                   |

## Graph Schema

**Nodes:** File, Function, Class, Interface, Method, Community, Process
**Edges (via CodeRelation.type):** CALLS, IMPORTS, EXTENDS, IMPLEMENTS, DEFINES, MEMBER_OF, STEP_IN_PROCESS
