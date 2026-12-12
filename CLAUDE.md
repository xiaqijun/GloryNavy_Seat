<!-- gitnexus:start -->
# GitNexus — Code Intelligence

Bind GitNexus to this checkout of **GloryNavy_Seat** by path using `list_repos`. Disambiguate same-name indexes before relying on results. Check freshness against this checkout. For an authorized index-only refresh, use `node .gitnexus/run.cjs analyze --index-only` at the root or `gitnexus analyze --index-only` with the installed CLI. Keep project instructions intact.

- Explore unfamiliar code with `query({search_query: "concept"})`. Use `context({name: "symbolName"})` for callers, callees and execution flows.
- Before editing any symbol (including a function, class or method), run `impact({target: "symbolName", direction: "upstream"})`. Report direct callers, affected processes and risk to the user before editing. Explicitly warn about HIGH or CRITICAL findings before proceeding.
- Rename symbols with GitNexus `rename`. Avoid textual find-and-replace for symbol renames.
- Before committing, run `detect_changes()` and verify the expected symbols and flows. For regression review use `detect_changes({scope: "compare", base_ref: "main"})`.
- If a required check cannot run against the correct snapshot, report the gap and pause only the affected action. Unknown impact cannot be treated as low risk.

## Resources

| Resource | Use for |
|----------|---------|
| `gitnexus://repo/GloryNavy_Seat/context` | Codebase overview, check index freshness |
| `gitnexus://repo/GloryNavy_Seat/clusters` | All functional areas |
| `gitnexus://repo/GloryNavy_Seat/processes` | All execution flows |
| `gitnexus://repo/GloryNavy_Seat/process/{name}` | Step-by-step execution trace |

## CLI

| Task | Read this skill file |
|------|---------------------|
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus/gitnexus-exploring/SKILL.md` |
| Blast radius / "What breaks if I change X?" | `.claude/skills/gitnexus/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus/gitnexus-guide/SKILL.md` |
| Index, status, clean, wiki CLI commands | `.claude/skills/gitnexus/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->
