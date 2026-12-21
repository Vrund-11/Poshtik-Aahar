# V2 execution queue — ordered, evidence-based
## Rules of execution
- Single checkout Desktop/foodmart, branch refactor/v2 only. V1 release/v1-candidate stays at bdde272. Never force-reset or overwrite user work.
- Before each batch inspect git status, active handoff, execution plan, queue and relevant API contracts. If another writer or unexplained uncommitted changes are present, do not edit concurrently. Preserve completed work.
- Choose first unverified actionable item below; skip external blockers and continue independent tasks. No paid resources, cloud provisioning, live payments, production data writes, TLS bypass, public pushes or secrets in logs. Routine local decisions do not need user approval. Explicitly ask only for real blockers, irreversible operations or required business decisions.
- Use bounded work batches; validate unit, API, browser, build, audit and relevant parity/load tests; fix failures or safely isolate incomplete work. Commit verified changes, update this queue, active handoff, chitchat and Graphify. Never call a prototype full feature parity.
- Mutating tests only with previously authorized disposable seeded DB, explicit opt-in and verified local target. New fixtures use unique IDs and remove only their own synthetic rows. Avoid arbitrary data resets. No duplicate full checkout.
## Product handoff
Admin: Add Restaurant -> identity -> business type -> outlet and tables -> subscription -> review -> atomic creation -> private owner credentials -> restaurant console -> import menu / check setup.
Owner: login -> replace temporary password -> review actual service defaults/team permissions and GST -> configure menu, tables, staff and payment -> readiness -> supervised practice order, kitchen, printer, settlement and reconciliation -> manually enable QR for service.
Neither provisioning nor readiness is a certification. Do not assume GST, online payment activation, hardware readiness or owner acceptance. The training workflow must be isolated before testing live transactions.
## Ordered tasks and acceptance gates
- [x] V1 checkpoint isolation; V2 React 19 and initial Vite/TanStack Router preview.
- [x] V2 setup read model benchmark and initial tenant-safe SQL optimization.
- [x] Atomic admin provisioning; common owner/admin readiness, manual credential handoff, first-password owner-workspace gate; API fixture passed.
- [x] Remove obsolete duplicate admin provisioning forms/handlers; unified existing shared wizard. Real mobile browser regression verifies invalid table cap, preset preview, creation, handoff and reopen; duplicate email rejection verified in the prior provisioning API fixture. Broader shared UI consolidation remains in reusable foundation.
- [ ] Harden onboarding completion: verify per-outlet menu/branch readiness, first-login enforcement across all staff routes, permission and entitlement consistency, tenant isolation, retries and safe recovery. Separate training from live service; guard go-live explicitly, without silently disabling existing V1 tenants.
- [ ] Optimize order placement and inventory: initial QR/POS replay authorization fix verified (key scoped to authorized session or counter context). Remaining: concurrent same-key recovery, session/round allocation, atomic/idempotent inventory deduction and void, measure p50/p95/p99 and query counts; add bounded seeded concurrent-order fixtures, exact stock deduction/rollback and kitchen event delivery evidence. Keep authoritative prices and permissions.
- [ ] Optimize settlement and reports; reconciliation across dine-in/takeaway, discounts, GST, service charge, payment idempotency, race cases, cancellation and retries. Verify inventory + accounting together.
- [ ] Migrate owner operational screens from Next to Vite in small slices; route parity, cookies, navigation, errors, tenant boundaries, offline/refresh and mobile. No duplicate app maintained permanently. Then POS, KDS, manager, customer, super-admin. Keep working Next routes until replacements pass.
- [ ] Drizzle candidate: trusted database CA, read parity, same SQL/runtime comparisons, then transactional semantics. Current certificate-trust blocker; never disable TLS. Continue Prisma optimization in parallel.
- [ ] Bun candidate: isolated local compatibility and benchmark, no global install without need; preserve Node until representative workloads demonstrate benefit. No rewrite to Go/Rust without measured justification.
- [ ] Marketing: lightweight standalone deployment, SEO and actual feature evidence, no paid runtime AI.
- [ ] Automated setup extras: batch menu validation, table/QR printing, staff invitations/role presets, resumable onboarding and recovery; test both takeaway-only and dine-in.
- [ ] Reusable foundation: extract stable typed domain, API/session, validation, UI, configuration, test fixtures and deployment boundaries after real usage. Eliminate duplicate business logic.
- [ ] Release verification: migration on copied test data, restore/rollback, full concurrency and device tests, admin/owner acceptance, V1 handoff; real Oracle/Razorpay credentials and authorized deployment are separate external gates.
## External gates
Oracle VM/account access, payment gateway sandbox credentials/live activation, actual restaurant devices and acceptance, trusted CA for Drizzle if not already locally available. No blockers prevent unrelated local code work.
