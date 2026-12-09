## Graphify, Parallel Execution & Cross-Agent Continuity (`AGENTS.md`)

### 1. Cross-Agent Context Hub (Gemini <-> Antigravity)
Before starting work or answering codebase questions, read:
- `docs/context-management/00-ACTIVE-HANDOFF.md` — Live handoff state, locks, and latest verified gate
- `docs/context-management/01-PRODUCT-ARCHITECTURE.md` — PostiKK Aaharr product/module structure
- `docs/context-management/02-API-AND-SCHEMA-CONTRACTS.md` — Auth, RBAC, loyalty, pricing, and DB rules
- `docs/context-management/03-FAST-EXECUTION-PLAYBOOK.md` — **Mandatory parallel subagent, workflow & plugin routing**
- `docs/06-testing-and-deployment/05-PRODUCTION-HARDENING-MASTER-PLAN.md` (and `docs/README.md`) — **Active production hardening plans**
- `chitchat-context.md` — Chronological cross-agent work log

When finishing edits in either **Antigravity** or **Gemini**, update `docs/context-management/00-ACTIVE-HANDOFF.md` and append a short log entry in `chitchat-context.md` so the other agent continues from your exact stopping point.

### 2. Mandatory Fast Parallel Implementation Rule
When implementing any non-trivial request:
1. Pick the required skills, MCP servers, and plugins upfront per `docs/context-management/03-FAST-EXECUTION-PLAYBOOK.md` (`context7`, `ui-ux-pro-max`, `mobbin`/`StitchMCP`, `agy-fast`, `chrome-devtools`/`browser`).
2. **Parallelize by default — do NOT code multi-layer changes serially in one thread** once requirements are agreed:
   - Broad search/audit -> launch 2–3 parallel `cavecrew-investigator` / `research` subagents.
   - Multi-layer features (Schema/Shared -> Backend -> Frontend -> Tests) -> launch parallel `invoke_subagent` workers (`Workspace: 'share'` or `'branch'` with non-overlapping files) or `run_workflow` (`parallel(..., workspace="branch")`).
   - Live UI verification -> delegate to `browser` subagent while running unit/API checks concurrently.

### 3. Graphify (`graphify-out/`)
- Before answering architecture or codebase questions, read `graphify-out/GRAPH_REPORT.md` for god nodes and community structure.
- If `graphify-out/wiki/index.md` exists, navigate it instead of reading raw files.
- For cross-module "how does X relate to Y" questions, prefer `graphify query "<question>"`, `graphify path "<A>" "<B>"`, or `graphify explain "<concept>"` over grep.
- After modifying code files in this session, run `graphify update .` to keep the graph current (AST-only, no API cost).
