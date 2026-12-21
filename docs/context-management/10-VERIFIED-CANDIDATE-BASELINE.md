# Verified V1 and V2 candidate baseline

This report supersedes the earlier V1/V2 rehearsal comparison. The earlier two rehearsal copies both contained V2 application source, so their timings cannot compare V1 with V2.

## Source identity

- V1: `codex/v1-hardening-draft` at `01bd23dfc5aa6e12b377b0665a0fce555d2b60a1`.
- V2: `codex/v2-hardening-draft` at `c810ef8f4f9efd19051d74b025b556c8a763a23f`.
- Reconstructed candidates were checked against Git blob/tree hashes for 14 top-level paths each, including `apps`, `backend`, `packages`, `prisma`, `scripts`, `tests`, package metadata and lockfiles. All 28 paths matched. These candidates differ in application source.
- The Windows `refactor/v2` checkout was not changed or switched for this verification. It contains staged work and separate unstaged fixes.

## Verification performed

| Check | V1 | V2 |
|---|---|---|
| `npm ci --ignore-scripts` and local Prisma 5 client generation | Pass | Pass |
| database, shared and backend TypeScript builds | Pass | Pass |
| unit suite with `USE_MEMORY_CACHE=true` | 48/48 pass | 50/50 pass |
| Next.js production web build | Pass | Pass, 62/62 routes generated |
| Fresh PostgreSQL migration | Pass, three migrations | Not rerun in this pass |
| API integration, E2E and load | Not rerun in this pass | Not rerun in this pass |

The V1 initial unit attempt was interrupted because Redis was present during the test process. Rerunning with the supported in-memory cache setting passed all 48 tests. This is a test environment adjustment, not a code change.

## Performance status

No valid new V1 versus V2 latency comparison is available yet. The old per-lane p95 figures remain invalid for cross-version conclusions. A future benchmark must run both exact candidates against equivalent fresh databases and traffic, capture raw request times across repeated runs, include error rate and resource use, and state workload and hardware. Do not use these build and unit passes as evidence of production performance or release readiness.

## Remaining verification

Run migrations for V2, isolated API integration and Playwright suites on both candidates, then fair repeated latency/load tests. The temporary Linux runner is currently full (`df` reports 100% of its 7.9 GB overlay used), and starting the disposable PostgreSQL container failed with `no space left on device`. No database rerun or new timing data was collected after that failure. Apply current checkout security fixes to candidate branches deliberately after tests, preserving staged source work.
