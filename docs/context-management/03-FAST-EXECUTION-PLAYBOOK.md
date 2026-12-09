# PostiKK Aaharr — Fast Parallel Execution & Plugin Routing Playbook (`03-FAST-EXECUTION-PLAYBOOK.md`)

> **Mandatory Rule for Both Agents:** Never implement multi-part features slowly in a single serial loop when work splits across independent modules (e.g., Schema + Backend + Frontend + Tests). Pick the fastest subagent topology, skill, and MCP plugin **before writing code**.

---

## 1. Execution Mode Decision Matrix

| Task Shape | What To Fire Immediately |
|---|---|
| **Broad investigation / impact check** | Spawn 2–3 parallel `cavecrew-investigator` (`define_subagent`) or `research` subagents (`Workspace: "inherit"`) covering routes, frontend callers, and tests concurrently. |
| **1–2 file surgical fix (path known)** | Use `agy-fast` (`apply_edits`) directly or spawn `cavecrew-builder`. |
| **Feature split across Backend + Frontend + Tests (3–10 files)** | Spawn parallel `invoke_subagent` (`TypeName: "self"`, `Workspace: "share"` or `"branch"`) with strict non-overlapping file ownership (`Backend Worker`, `Frontend Worker`, `Test Worker`). |
| **Large fan-out across 4+ independent modules/pages** | Use `run_workflow` (`parallel(..., workspace="branch")`) so workers execute and self-verify in parallel, then merge & run final test gate once. |
| **Final bug / security / regression audit** | Spawn `cavecrew-reviewer` alongside final test run. |
| **Live Web UI / E2E / A11y / LCP check** | Delegate immediately to `browser` subagent (`chrome-devtools` skills). |

---

## 2. Subagent Definition Contract (`cavecrew` + `superpowers`)

- Define & reuse lightweight caveman-output subagents (`define_subagent`) to save ~60% main-context tokens:
  - `cavecrew-investigator`: read-only location finder (`path:line — symbol`).
  - `cavecrew-builder`: `EnableWriteTools: true`, surgical `<=2` files.
  - `cavecrew-reviewer`: diff/security bug finder (`path:line: severity: fix`).
- For parallel `self` writers (`Workspace: "share"` / `"branch"`), assign disjoint directories (e.g. `backend/src/modules/*` vs `apps/web/app/(pos)/*` vs `backend/src/tests/*`) so merging back has zero conflicts.

---

## 3. Plugin, MCP & Skill Routing Checklist (Pick Upfront)

| Need | Tool / Skill / MCP |
|---|---|
| **Codebase architecture & relationships** | `graphify-out/GRAPH_REPORT.md`, `graphify query` / `path` / `explain`, `agy-fast` (`batch_search`, `quick_outline`) |
| **Multi-file atomic edits & checks** | `agy-fast` (`apply_edits` with `bestEffort: true` + inline `verify`, `run_checks`) |
| **Docs for SDKs/Frameworks (Next, Hono, Prisma, Razorpay)** | `context7` (`resolve-library-id` -> `query-docs`) |
| **UI / Screen design & redesigns** | `ui-ux-pro-max` (`scripts/search.py`), `mobbin` (`best-practices`, `search`, `redesign-screen`), `StitchMCP` |
| **Browser QA / Auth / Cookies / LCP / A11y** | `browser` subagent, `chrome-devtools` (`a11y-debugging`, `cookie-debugging`, `debug-optimize-lcp`) |
| **Structured feature / bug workflow** | `superpowers`: `brainstorming` -> `writing-plans` -> `subagent-driven-development` -> `verification-before-completion` |
