---
name: gitnexus-cli
description: "Use to verify or fully rebuild this repository's GitNexus index, list indexed repositories, or handle an explicit request for index cleanup or wiki generation."
---

# GitNexus CLI Commands

## Index maintenance

Run the appropriate command from the repository root.

| Task | Command |
| --- | --- |
| Verify the existing index without rebuilding | `npm run gitnexus:check` |
| Create the index or perform an authorized refresh or recovery | `npm run gitnexus:rebuild` |

The check verifies the checkout, HEAD, indexed file contents and tool identity. It checks node IDs and graph totals, then tests an upstream query for a sample function. Its returned `risk` belongs to that function.

[Select the workspace index](../gitnexus-guide/SKILL.md#select-the-workspace-index). Use the absolute checkout path matched by `list_repos` as `root` and the verified `branch` from `.gitnexus/meta.json` as `indexedBranch`.

Before committing, review `git diff --cached` and run `detect_changes({repo: root, branch: indexedBranch, scope: "staged"})`. Report the diff's `summary.risk_level` separately. Warn about HIGH or CRITICAL findings before proceeding.

The rebuild forces a full index-only refresh, bypasses the parse cache and runs the same checks automatically. Never invoke the analyzer directly or use incremental updates, even if a tool suggests them. Past incremental updates caused empty node IDs and unreliable impact ratings.

## Global registration

During an authorized `npm run gitnexus:rebuild`, let GitNexus create or update only this checkout's entry in the normal global registry. Do not redirect `GITNEXUS_HOME` to a temporary directory or edit `registry.json` by hand. Preserve other repositories' entries, global skills, installed tools and dependencies, and MCP configuration.

After the rebuild, verify the registration before reporting success.

1. Match `repoPath` and `storagePath` in `.gitnexus/meta.json` to the absolute checkout path and its `.gitnexus` directory.
2. Find the entry with matching `path` and `storagePath` in `list_repos({})`. Compare its `branch`, `indexedAt` and `lastCommit` with the project metadata. Both `lastCommit` values must match the output of `git rev-parse HEAD`.
3. Run a [scoped query](../gitnexus-guide/SKILL.md#tools-reference) and check for a stale index warning. If the listing or query remains stale, report the discrepancy and recheck the selected paths and branch before using the results.

## Setup and recovery

- For a fresh clone, a moved checkout or missing tools, follow [GitNexus maintenance](../../../../docs/development.md#gitnexus-索引维护). Use the installed CLI and Node runtime. Set `GITNEXUS_CLI` and, if needed, `GITNEXUS_NODE` in the current shell only.
- If the index is stale, missing or damaged, use the rebuild command when authorized. A read-only request permits checks only. Do not delete the index as a repair step.
- If verification fails, report the failed step and pause only work that depends on the affected results. Do not use those ratings until verification passes.

## Other operations

- **List repositories.** Use `list_repos` or the installed CLI's `list` subcommand.
- **Clean an index.** The `clean` subcommand deletes the index and removes its registration. It requires explicit authorization for the specific target.
- **Generate a wiki.** Only on request, consult the installed CLI's `wiki --help` for provider, model, and concurrency options. Confirm the permitted data scope before sending code to an external service. Publishing with `--gist` requires separate authorization.
