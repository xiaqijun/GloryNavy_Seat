---
name: gitnexus-refactoring
description: "Use when the user wants to rename, extract, split, move, or restructure code safely. Examples: \"Rename this function\", \"Extract this into a module\", \"Refactor this class\", \"Move this to a separate file\""
---

# Refactoring with GitNexus

## When to Use

- "Rename this function safely"
- "Extract this into a module"
- "Split this service"
- "Move this to a new file"
- Any task involving renaming, extracting, splitting, or restructuring code

## Workflow

> From the repository root, run `npm run gitnexus:check` to verify the existing index. If it is stale, missing or damaged and a refresh is authorized, use only `npm run gitnexus:rebuild` for a full rebuild with automatic checks. Let GitNexus [update this checkout's global entry](../gitnexus-cli/SKILL.md#global-registration). Never use incremental updates. If verification fails, report the failure and withhold affected ratings until the checks pass.

[Select the workspace index](../gitnexus-guide/SKILL.md#select-the-workspace-index). Use the absolute checkout path matched by `list_repos` as `root` and the verified `branch` from `.gitnexus/meta.json` as `indexedBranch`.

Before editing a symbol, run `impact({repo: root, branch: indexedBranch, target: "X", direction: "upstream"})`. Report direct callers, affected processes and the returned `risk`. Explicitly warn the user before proceeding on HIGH or CRITICAL findings.

Find related execution flows with `query({repo: root, branch: indexedBranch, search_query: "X"})` and inspect references with `context({repo: root, branch: indexedBranch, name: "X"})`. Plan changes to interfaces, implementations, callers and tests in dependency order.

## Rename a symbol

Preview a rename with GitNexus before applying it.

```js
rename({
  repo: root,
  branch: indexedBranch,
  symbol_name: "captureDialogLayout",
  file_path: "web/e2e/dialog-layout.ts",
  new_name: "captureDialogLayoutPreview",
  dry_run: true
})
```

1. Verify `applied` is false. If the response is ambiguous, use the matching `symbol_uid` in place of `symbol_name` and repeat the preview.
2. Inspect the proposed files and edits, including both `graph` and `text_search` matches. Check dynamic references, configuration, exported names and compatibility requirements in source.
3. Only for an authorized rename, repeat the reviewed request with `dry_run: false`. Check the resulting diff and test affected flows.

## Extract a module or split a service

- Inspect callers and callees for each symbol. Check the upstream impact before each edit.
- For extraction, define the new interface, move the implementation and update imports.
- For a split, group callees by responsibility, create the smaller units and update callers.
- Check string references and external APIs separately. Preserve compatibility where required.

For a custom caller search, read the repository schema and pass the query in `statement`.

```js
cypher({
  repo: root,
  branch: indexedBranch,
  statement: "MATCH (caller)-[:CodeRelation {type: 'CALLS'}]->(f:Function {name: 'captureDialogLayout'}) RETURN caller.name, caller.filePath"
})
```

## Verify the diff

During refactoring, `detect_changes({repo: root, branch: indexedBranch, scope: "all"})` compares the working tree to HEAD. Check new untracked files separately and run tests for affected processes.

Before committing, stage the intended changes, review `git diff --cached` and run `detect_changes({repo: root, branch: indexedBranch, scope: "staged"})`. Verify the changed files, symbols and flows. Repeat after changing the staging area.

Report the returned `summary.risk_level` separately from the symbol's `risk`. Never calculate a rating from counts. Flag HIGH or CRITICAL findings before proceeding. Follow the [impact review](../gitnexus-impact-analysis/SKILL.md#interpreting-risk) for unknown, partial or truncated results.
