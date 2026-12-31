---
name: gitnexus-debugging
description: "Use when the user is debugging a bug, tracing an error, or asking why something fails. Examples: \"Why is X failing?\", \"Where does this error come from?\", \"Trace this bug\""
---

# Debugging with GitNexus

## When to Use

- "Why is this function failing?"
- "Trace where this error comes from"
- "Who calls this method?"
- "This endpoint returns 500"
- Investigating bugs, errors, or unexpected behavior

## Workflow

> From the repository root, run `npm run gitnexus:check` to verify the existing index. If it is stale, missing or damaged and a refresh is authorized, use only `npm run gitnexus:rebuild` for a full rebuild with automatic checks. Let GitNexus [update this checkout's global entry](../gitnexus-cli/SKILL.md#global-registration). Never use incremental updates. If verification fails, report the failure and withhold affected ratings until the checks pass.

[Select the workspace index](../gitnexus-guide/SKILL.md#select-the-workspace-index). Use the absolute checkout path matched by `list_repos` as `root` and the verified `branch` from `.gitnexus/meta.json` as `indexedBranch`.

```
1. query({repo: root, branch: indexedBranch, search_query: "<error or symptom>"}) → Find related execution flows
2. context({repo: root, branch: indexedBranch, name: "<suspect>"}) → See callers/callees/processes
3. READ gitnexus://repo/{name}/process/{name} → Trace execution flow
4. If needed, follow the local “Trace callers with Cypher” example below.
```

## Checklist

```
- [ ] Understand the symptom (error message, unexpected behavior)
- [ ] query for error text or related code
- [ ] Identify the suspect function from returned processes
- [ ] context to see callers and callees
- [ ] Trace execution flow via process resource if applicable
- [ ] cypher for custom call chain traces if needed
- [ ] Read source files to confirm root cause
```

## Debugging Patterns

| Symptom              | GitNexus Approach                                          |
| -------------------- | ---------------------------------------------------------- |
| Error message        | `query` for error text → `context` on throw sites |
| Wrong return value   | `context` on the function → trace callees for data flow    |
| Intermittent failure | `context` → look for external calls, async deps            |
| Performance issue    | `context` → find symbols with many callers (hot paths)     |
| Recent regression    | `detect_changes({repo: root, branch: indexedBranch, scope: "all"})` for tracked changes since HEAD |

## Tools

**query** — find code related to error:

```
query({repo: root, branch: indexedBranch, search_query: "payment validation error"})
→ Processes: CheckoutFlow, ErrorHandling
→ Symbols: validatePayment, handlePaymentError, PaymentException
```

**context** — full context for a suspect:

```
context({repo: root, branch: indexedBranch, name: "validatePayment"})
→ Incoming calls: processCheckout, webhookHandler
→ Outgoing calls: verifyCard, fetchRates (external API!)
→ Processes: CheckoutFlow (step 3/7)
```

### Trace callers with Cypher

Read the repository schema first. This query follows incoming calls for one or two hops. Put `*1..2` immediately after `CodeRelation`, before the property filter. Bind the function name through `params` and use `length(path)` for the depth.

```js
cypher({
  repo: root,
  branch: indexedBranch,
  statement: "MATCH path = (a)-[:CodeRelation*1..2 {type: 'CALLS'}]->(b:Function {name: $fn}) RETURN a.name AS caller, length(path) AS depth LIMIT 10",
  params: {fn: "captureDialogLayout"}
})
```

## Example: "Payment endpoint returns 500 intermittently"

```
1. query({repo: root, branch: indexedBranch, search_query: "payment error handling"})
   → Processes: CheckoutFlow, ErrorHandling
   → Symbols: validatePayment, handlePaymentError

2. context({repo: root, branch: indexedBranch, name: "validatePayment"})
   → Outgoing calls: verifyCard, fetchRates (external API!)

3. READ gitnexus://repo/my-app/process/CheckoutFlow
   → Step 3: validatePayment → calls fetchRates (external)

4. Root cause: fetchRates calls external API without proper timeout
```
