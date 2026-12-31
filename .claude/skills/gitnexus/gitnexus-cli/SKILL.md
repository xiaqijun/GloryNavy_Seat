---
name: gitnexus-cli
description: "Use to verify or fully rebuild this repository's GitNexus index, list indexed repositories, or handle an explicit request for index cleanup or wiki generation."
---

# GitNexus CLI Commands

## Index maintenance

Use `list_repos` to match the index to the absolute path of this checkout. Resolve any duplicate names before using results. Choose the appropriate command and run it from the repository root.

| Task | Command |
| --- | --- |
| Verify the existing index without rebuilding | `npm run gitnexus:check` |
| Create the index or perform an authorized refresh or recovery | `npm run gitnexus:rebuild` |

The check verifies the checkout, HEAD, indexed file contents and tool identity. It checks node IDs and graph totals, then tests an upstream query for a sample function. Its returned `risk` belongs to that function.

Before committing, review `git diff --cached` and run `detect_changes({repo: root, scope: "staged"})` with the matched checkout path as `root`. Report the diff's `summary.risk_level` separately. Warn about HIGH or CRITICAL findings before proceeding.

The rebuild forces a full index-only refresh, bypasses the parse cache and runs the same checks automatically. Never invoke the analyzer directly or use incremental updates, even if a tool suggests them. Past incremental updates caused empty node IDs and unreliable impact ratings.

## Setup and recovery

- For a fresh clone, a moved checkout or missing tools, follow [GitNexus maintenance](../../../../docs/development.md#gitnexus-索引维护). Use the installed CLI and Node runtime. Set `GITNEXUS_CLI` and, if needed, `GITNEXUS_NODE` in the current shell only.
- If the index is stale, missing or damaged, use the rebuild command when authorized. A read-only request permits checks only. Do not delete the index as a repair step.
- If verification fails, report the failed step and pause only work that depends on the affected results. Do not use those ratings until verification passes.
- After a successful rebuild, confirm the checkout and commit with `list_repos`. If the MCP context still shows stale data, verify the selected path and reconnect the client before relying on it.

## Other operations

- **List repositories.** Use `list_repos` or the installed CLI's `list` subcommand.
- **Clean an index.** The `clean` subcommand deletes the index and removes its registration. It requires explicit authorization for the specific target.
- **Generate a wiki.** Only on request, consult the installed CLI's `wiki --help` for provider, model, and concurrency options. Confirm the permitted data scope before sending code to an external service. Publishing with `--gist` requires separate authorization.
