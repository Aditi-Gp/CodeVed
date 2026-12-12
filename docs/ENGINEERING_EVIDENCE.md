# Engineering evidence

The queue, Docker runner, lease recovery, idempotency, worker observability, CI expansion, and catalogue resilience work in this report were completed as independent improvements after the AlgoUniversity internship. The reviewed code baseline is `f66e415`. Internship-specific feature and performance claims require their own dated evidence.

## Implementation and evidence

| Area | Original architecture | Follow-up changes and evidence |
| --- | --- | --- |
| Execution | Public HTTP services compiled and ran user code as child processes | A dedicated worker runs each attempt in a separately configured Linux container. API and compiler processes enqueue and return results. Hosted Linux CI verified the sandbox controls and three-language Compose smoke path. |
| Reliability | The API wrote the record after judging and had no durable queue | MongoDB claims, leases, retry limits, idempotency and dead-letter states. Integration checks cover concurrent claim and replay, stale write rejection, and termination and replacement of a real native test worker. |
| Auth | Bearer middleware accepted refresh tokens and the auth route had a fallback signing secret | Explicit token-purpose checks and required startup secret. Regression covers both refresh and access routes. |
| Catalogue | Production intermittently displayed an error and offered retry | The new client is cancellable, distinguishes failure from empty results, and retries a transient catalogue read once. Search works locally. Production is still running its previous release. |
| Repository | Vendored server dependencies and two frontend builds | Removed 1,885 paths from Git tracking while keeping local dependency files. Clean lockfile installs passed for the server, compiler, and primary UI. Both frontends build. The older SPA still emits warnings about its Three.js vendor dependencies, browsers data and bundle size. |
| Deployment | Historical AWS Fargate, ECR and CloudWatch log templates with legacy scripts | Compose now includes an isolated worker control plane. The live catalogue browser request used a Render endpoint. The active AWS topology, IAM, cost and database state could not be established from the artifacts. The GitHub About URL was updated and verified. |

## Verification

| Check | Command or evidence | Result |
| --- | --- | --- |
| Dependency installs | `npm ci` with each of the three application lockfiles in disposable directories | Passed for `backend`, `server`, and `codeved-react`. |
| Static lint and builds | `node codeved-react/node_modules/eslint/bin/eslint.js --config codeved-react/eslint.config.js backend server tests benchmarks codeved-react/src codeved-react/e2e`, Vite builds for both frontends | Passed. |
| Judge tests | `node --test tests/judge.test.mjs` | 7 passed with native toolchains and a disposable MongoDB. |
| Queue and crash recovery | `node --test tests/queue.test.mjs` | 4 passed. Includes killing the original worker, expiring its lease in MongoDB, and starting the replacement. |
| Native stack smoke | `node tests/local-stack.mjs tests/smoke.mjs` | Passed for built routes, sign-in, C++ judging, saved verdict, idempotency, Python and Java runs. |
| Browser checks | [Local Playwright configuration](../codeved-react/playwright.config.js) | 6 passed with Chromium. An earlier Windows runner exited before the smoke result and the full rerun passed. |
| Production browser checks | [Initial capture](live-browser-2026-12-12.json), [repeat capture](live-browser-repeat-2026-12-12.json) | Public routes checked on desktop, tablet and mobile. One catalogue fetch aborted with no HTTP status, then later visits worked. The repeat also checked editor loading, Python selection and the signed-out dashboard. |
| Concurrent benchmark | [Method and raw data](../benchmarks/README.md) | 273 measured jobs passed. At 50 clients on a two-slot native worker, p95 was 74.50 s C++, 19.75 s Python, and 39.71 s Java. |
| Matched baseline comparison | [Archived inline runner](../benchmarks/windows-baseline-2026-12-12.json), [queued worker telemetry](../benchmarks/windows-native-telemetry-2026-12-12.json) | 45 measured jobs passed on each implementation at five clients. The queued two-slot worker had higher p95 latency in all three languages. |
| Docker and containers | `docker compose build sandbox` and `node --test tests/sandbox.test.mjs` | Passed on GitHub's Ubuntu runner, along with a clean Docker Compose build and smoke test. |
| GitHub Actions | [Testing branch run](https://github.com/Aditi-Gp/CodeVed/actions/runs/49010739646) | Both the judge regression and Compose jobs passed remotely. |
| Worker scaling | [Three 50-client configurations](../benchmarks/README.md#worker-scaling-at-50-clients) | 450 measured Python jobs passed on the same host. One, two and four workers achieved 5.33, 6.73 and 6.26 jobs/s. Each configuration persisted exactly its expected number of result records. |
| Timed worker recovery | [Three trials and raw data](../benchmarks/README.md#worker-termination-and-recovery) | 24 of 24 interrupted native jobs recovered after natural lease expiry. Pooled median was 35.80 s and p95 was 41.55 s, with zero duplicate persisted verdicts or missing jobs. |
| Scaling variability | [Independent blocks and host profile](../benchmarks/README.md#independent-scaling-repeats-and-four-worker-profile) | 300 further jobs completed across six fresh stacks. Four workers finished the batches faster than two while individual compile and runtime stages slowed. |

The Vercel frontend release is deployed and the saved-catalogue behavior passed a browser-only outage simulation on the public domain. A public compiler run returned the expected result through the existing execution endpoint. The isolated backend worker rollout, authenticated journeys on the updated backend, and the cause of the Render stalls remain open. [Deployment verification](DEPLOYMENT_VALIDATION.md)

## Claims

| Claim | Evidence rating | Defensible wording |
| --- | --- | --- |
| 50+ concurrent executions | Contradicted by implementation | Tested 50 concurrent HTTP clients per language against a two-slot native worker. |
| 70% lower latency | Not verified | Remove the percentage. The current five-client native comparison had higher queue-enabled latency. It does not measure the historical internship claim. |
| 197/200 adversarial submissions contained | Not verified | Remove the count. Report only the isolation properties exercised by a successful container test run. |
| Isolated Docker containers | Verified with qualification | Per-attempt Docker isolation passed the named tests on GitHub's Linux runner. The live service's rollout and broader containment claims remain unverified. |
| 50 Playwright tests | Contradicted by implementation | The repository has a focused browser suite. Use the actual case count and run results. |
| GitHub Actions | Verified | The expanded workflow passed on the testing branch. |
| C++, Python and Java | Verified with qualification | Executed all three languages in the local native regression and smoke tests. |
| Submission persistence | Verified | Tested persisted verdicts, user progress, duplicate-request behavior, failed writes and native worker recovery with disposable MongoDB. |
| AWS deployment | Partially verified | The repository contains AWS Fargate and ECR deployment artifacts. Current AWS deployment and production usage remain unverified. |

An interview-safe summary is “Built a C++, Python and Java online judge with a MongoDB-backed job queue, fenced worker recovery and idempotent submissions. In an initial same-host Python benchmark at 50 concurrent clients, doubling the worker processes increased throughput by 26.2% and reduced p95 queue wait by 20.2%. Recovered 24 of 24 jobs across three controlled worker-termination trials with a median persisted-verdict time of 35.80 seconds and zero duplicate verdicts.”

## Changed files

- Runtime and persistence. `backend/index.js`, `backend/executors/{baseExecutor,dockerWorkspace,index}.js`, `server/{server,worker}.js`, `server/models/Submission.js`, `server/services/{executionQueue,judgeSubmission,runCode,submissionProgress}.js`
- API handling. `server/middleware/{auth,rateLimiter}.js`, `server/routes/{auth,problems,submit,users}.js`
- Clients. `codeved-react/src/{api,problemlist}`, `frontend/src/pages/ProblemDetails.jsx`, `frontend/src/utils/executionApi.js`
- Build and CI. `backend/{Dockerfile,Sandbox.Dockerfile}`, `server/Dockerfile`, `docker-compose.yml`, `.github/workflows/ci.yml`, `Makefile`, `codeved-react/{package.json,package-lock.json,eslint.config.js,playwright.config.js}`
- Tests and evidence. `tests/{judge.test,queue.test,sandbox.test,smoke,local-stack}.mjs`, `codeved-react/e2e/`, `benchmarks/`, `docs/`, `README.md`, `.gitignore`
