---
name: gitnexus-guide
description: "Use when the user asks about GitNexus itself — available tools, how to query the knowledge graph, MCP resources, graph schema, or workflow reference. Examples: \"What GitNexus tools are available?\", \"How do I use GitNexus?\""
---

# GitNexus Guide

Quick reference for all GitNexus MCP tools, resources, and the knowledge graph schema.

## Always Start Here

> From the repository root, run `npm run gitnexus:check` to verify the existing index. If it is stale, missing or damaged and a refresh is authorized, use only `npm run gitnexus:rebuild` for a full rebuild with automatic checks. Never use incremental updates. If verification fails, report the failure and withhold affected ratings until the checks pass.

For code understanding, debugging, impact analysis, or refactoring, follow these steps.

1. Use `list_repos` to match the checkout by path, then read `gitnexus://repo/{name}/context` for an overview.
2. **Match your task to a skill below** and **read that skill file**
3. **Follow the skill's workflow and checklist**

## Skills

| Task                                         | Skill to read       |
| -------------------------------------------- | ------------------- |
| Understand architecture / "How does X work?" | `gitnexus-exploring`         |
| Blast radius / "What breaks if I change X?"  | `gitnexus-impact-analysis`   |
| Trace bugs / "Why is X failing?"             | `gitnexus-debugging`         |
| Rename / extract / split / refactor          | `gitnexus-refactoring`       |
| Tools, resources, schema reference           | `gitnexus-guide` (this file) |
| Index checks, full rebuilds, cleanup, wiki   | `gitnexus-cli`               |

## Tools Reference

Use the absolute checkout path from `list_repos` as `root`. These examples use the MCP parameter names.

| Example | Purpose |
| --- | --- |
| `query({repo: root, search_query: "captureDialogLayout"})` | Find related symbols and execution flows. |
| `context({repo: root, name: "captureDialogLayout", file_path: "web/e2e/dialog-layout.ts"})` | Inspect callers and callees for the exact symbol. |
| `impact({repo: root, target: "captureDialogLayout", direction: "upstream", includeTests: true})` | Report the returned `risk`, direct callers and affected processes before editing. |
| `detect_changes({repo: root, scope: "staged"})` | Before committing, compare the result with `git diff --cached` and report `summary.risk_level`. Repeat after restaging. |
| `rename({repo: root, symbol_name: "captureDialogLayout", new_name: "captureDialogLayoutPreview", dry_run: true})` | Preview a rename. Review edits before applying any authorized change. |
| `cypher({repo: root, statement: "MATCH (f:Function {name: 'captureDialogLayout'}) RETURN count(f) AS total"})` | Query the graph after checking the repository schema. |

Use the returned ratings for their respective scopes. Do not infer them from counts. Warn about HIGH or CRITICAL findings and follow the [impact review](../gitnexus-impact-analysis/SKILL.md#interpreting-risk) for incomplete or unknown results. The default change check covers only unstaged edits.

## Resources Reference

Lightweight reads (~100-500 tokens) for navigation:

| Resource                                       | Content                                   |
| ---------------------------------------------- | ----------------------------------------- |
| `gitnexus://repo/{name}/context`               | Stats, staleness check                    |
| `gitnexus://repo/{name}/clusters`              | All functional areas with cohesion scores |
| `gitnexus://repo/{name}/cluster/{clusterName}` | Area members                              |
| `gitnexus://repo/{name}/processes`             | All execution flows                       |
| `gitnexus://repo/{name}/process/{processName}` | Step-by-step trace                        |
| `gitnexus://repo/{name}/schema`                | Graph schema for Cypher                   |

## Graph Schema

**Nodes:** File, Function, Class, Interface, Method, Community, Process
**Edges (via CodeRelation.type):** CALLS, IMPORTS, EXTENDS, IMPLEMENTS, DEFINES, MEMBER_OF, STEP_IN_PROCESS

For a parameterized caller query, see the [debugging example](../gitnexus-debugging/SKILL.md#tools).
