---
name: gitnexus-impact-analysis
description: "Use when the user wants to know what will break if they change something, or needs safety analysis before editing code. Examples: \"Is it safe to change X?\", \"What depends on this?\", \"What will break?\""
---

# Impact Analysis with GitNexus

## When to Use

- "Is it safe to change this function?"
- "What will break if I modify X?"
- "Show me the blast radius"
- "Who uses this code?"
- Before editing any symbol
- Before committing — to understand what your changes affect

## Workflow

> From the repository root, run `npm run gitnexus:check` to verify the existing index. If it is stale, missing or damaged and a refresh is authorized, use only `npm run gitnexus:rebuild` for a full rebuild with automatic checks. Let GitNexus [update this checkout's global entry](../gitnexus-cli/SKILL.md#global-registration). Never use incremental updates. If verification fails, report the failure and withhold affected ratings until the checks pass.

[Select the workspace index](../gitnexus-guide/SKILL.md#select-the-workspace-index). Use the absolute checkout path matched by `list_repos` as `root` and the verified `branch` from `.gitnexus/meta.json` as `indexedBranch`.

## Before editing a symbol

1. Run an upstream query for the exact symbol. Supply `file_path` or `target_uid` to resolve ambiguous names. Include tests when checking test helpers.
2. Report the direct callers, affected processes and returned `risk` before editing. Warn the user explicitly about HIGH or CRITICAL findings before proceeding.
3. Review direct dependencies first, then follow indirect paths to identify tests. Depth measures distance from the target. It does not establish breakage.

For example, inspect the dialog screenshot helper and its test callers.

```js
impact({
  repo: root,
  branch: indexedBranch,
  target: "captureDialogLayout",
  file_path: "web/e2e/dialog-layout.ts",
  direction: "upstream",
  includeTests: true
})
```

Use `byDepth["1"]` for direct callers, `summary.direct` for their count and `summary.processes_affected` for the process count. Inspect the relevant process traces and source files. A summary-only response omits the caller list.

## Before committing

1. Stage only the intended changes. Review `git diff --cached --name-status` and `git diff --cached`, including newly staged files.
2. Run `detect_changes({repo: root, branch: indexedBranch, scope: "staged"})` on that exact staging area. Compare `summary.changed_files`, `changed_symbols` and `affected_processes` with the staged diff. Review unindexed files directly. If Git shows staged changes but the tool reports none, resolve the discrepancy before committing.
3. Report `summary.risk_level` for the staged diff. Warn about HIGH or CRITICAL results before committing. If anything is staged or unstaged afterward, repeat the review and staged check.

Use `scope: "unstaged"` for tracked edits outside the staging area (the default) or `scope: "all"` for a working tree comparison with HEAD. For a separate regression review, run `detect_changes({repo: root, branch: indexedBranch, scope: "compare", base_ref: "main"})` when main is the intended Git baseline. Keep `branch` on the verified index even if `base_ref` differs. None of these replaces the staged check.

## Interpreting risk

- Keep the symbol's `risk` and the diff's `summary.risk_level` separate. Quote the values returned for the current request. Counts, depth and business sensitivity help plan the review, but never use them to assign a rating.
- Report missing ratings, UNKNOWN and `partial: true` as unresolved. Preserve any returned warnings. Zero results from an incomplete query do not establish safety.
- If the response or a listing is truncated, state the limitation and inspect omitted items using pagination where supported, the Git diff and the source. Pause only actions that depend on an unresolved check.
