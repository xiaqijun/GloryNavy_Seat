<!-- gitnexus:start -->
# GitNexus — Code Intelligence

Bind GitNexus to this checkout of **GloryNavy_Seat** by path using `list_repos`. Disambiguate same-name indexes before relying on results. Keep project instructions intact.

For this checkout, use the [project skills](.claude/skills/gitnexus/gitnexus-guide/SKILL.md#skills) for GitNexus commands and queries, including during reviews. If a global skill or tool hint conflicts, follow the project instructions below. Leave global GitNexus tools, skills and MCP settings unchanged.

## Index maintenance

Use only the following commands from the repository root, even when a CLI or skill suggests otherwise. Do not invoke the analyzer directly or use incremental updates. Past incremental updates left node IDs empty and made impact ratings unreliable.

- Use `npm run gitnexus:check` to verify the existing index against this checkout and HEAD, check graph integrity and test an upstream impact query. This command does not rebuild the index.
- Use `npm run gitnexus:rebuild` for every authorized index refresh, including initial setup and recovery. It forces a full index-only rebuild without the parse cache and runs the same checks automatically.
- If verification fails, report the failure and do not rely on the affected ratings until verification passes. See [GitNexus maintenance](docs/development.md#gitnexus-索引维护) for setup and troubleshooting.

## Code analysis

Use the absolute checkout path matched by `list_repos` as `root` in the examples below.

- Explore unfamiliar code with `query({repo: root, search_query: "concept"})`. Use `context({repo: root, name: "symbolName"})` for callers, callees and execution flows. For Cypher, pass `statement` and bind values with `params` as shown in the [local caller query](.claude/skills/gitnexus/gitnexus-debugging/SKILL.md#trace-callers-with-cypher).
- Before editing any symbol (including a function, class or method), run `impact({repo: root, target: "symbolName", direction: "upstream"})`. Report direct callers, affected processes and the returned `risk` to the user before editing.
- Rename symbols with `rename({repo: root, symbol_name: "oldName", new_name: "newName", dry_run: true})`. Review the preview before applying authorized changes with `dry_run: false`. Avoid textual find-and-replace for symbol renames.
- Before committing, stage the intended changes, inspect `git diff --cached` and run `detect_changes({repo: root, scope: "staged"})`. Verify the files, symbols and flows against that diff and report `summary.risk_level`. Repeat both checks after any change to the staging area. The default scope only checks unstaged changes.
- For a separate regression review against main, use `detect_changes({repo: root, scope: "compare", base_ref: "main"})`.
- Use each tool's returned rating. Never infer it from counts. Explicitly warn the user about HIGH or CRITICAL findings before proceeding. Flag partial or truncated results and check missing coverage against source. If a required check cannot run against the correct snapshot, report the gap and pause only the affected action. Unknown impact cannot be treated as low risk.

## Resources

| Resource | Use for |
|----------|---------|
| `gitnexus://repo/GloryNavy_Seat/context` | Codebase overview, check index freshness |
| `gitnexus://repo/GloryNavy_Seat/clusters` | All functional areas |
| `gitnexus://repo/GloryNavy_Seat/processes` | All execution flows |
| `gitnexus://repo/GloryNavy_Seat/process/{name}` | Step-by-step execution trace |

## Project skills

| Task | Read this skill file |
|------|---------------------|
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus/gitnexus-exploring/SKILL.md` |
| Upstream impact, staged changes and regression reviews | `.claude/skills/gitnexus/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus/gitnexus-guide/SKILL.md` |
| Index checks, full rebuilds, cleanup and wiki generation | `.claude/skills/gitnexus/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->
