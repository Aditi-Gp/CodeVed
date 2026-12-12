# Engineering audit

Baseline `f66e415` on `codex/judge-reliability`, reviewed 12 December 2026. Findings below describe the baseline unless stated otherwise.

```mermaid
flowchart LR
    Browser[React multipage frontend] -->|JWT and source| API[Express application API]
    Browser -->|source and stdin| Compiler[Express compiler API]
    API -->|users, problems, submissions| DB[(MongoDB)]
    API -->|compile once and evaluate each case| Judge[Judge service]
    Judge -->|local child processes| Tools[Compiler and language runtimes]
    Compiler -->|local child processes| Tools
    Tools --> Workspace[Job temporary directory]
    Judge -->|verdict and public case results| API
    API -->|persist before HTTP verdict| DB
```

The Compose entry point builds `codeved-react/` with Vite and serves it through Nginx. `codeved-react/src/problemdetails.jsx` calls `src/api.js` for runs and submissions. `server/middleware/auth.js` verifies bearer tokens for judged submissions and owner-scoped reads. `server/routes/submit.js` reads the problem, calls `server/services/judgeSubmission.js`, and inserts a `Submission` before returning a verdict. The judge checks public cases first and omits private case details. Progress is derived from stored attempts in `server/services/submissionProgress.js`. `backend/index.js` serves anonymous custom-input runs. Both paths share the executors in `backend/executors/`. No schema migration tool exists. `server/seed.js` inserts sample problems without replacing existing rows.

| Severity | Verified baseline finding | Remediation and dependencies |
| --- | --- | --- |
| Critical | `server/routes/submit.js` and `backend/index.js` execute submitted source under their own service accounts. `baseExecutor.js` filters the child's direct environment and caps time and output. Filesystem access, networking, CPU, memory and process counts remain shared. | Move both public paths to a dedicated worker and validate hardened containers before public use. |
| High | A process restart before `Submission.create` loses an accepted request. A client retry after an ambiguous response creates a new attempt. | Persist work before execution, fence worker updates with a lease, and scope idempotency keys to the user. |
| High | The anonymous compiler has no execution-specific rate limit or bounded worker concurrency. The server limiter is per process. | Bound resource use at execution and apply admission limits before exposing a public runner. |
| High | `docker-compose.yml` ships credentials intended for local use, while deployment files represent older ECS workflows. | Verify the live release, task roles, secret references and network configuration before planning any rollout. |
| Medium | The production catalogue rendered a load error, then displayed 25 cards after one manual retry. The frontend document and JavaScript ran. The available browser observation did not identify why the first API attempt failed. | Add bounded retry, cancellation and meaningful API diagnostics. Confirm the underlying cause with request and infrastructure logs. |
| Medium | `frontend/` is referenced by `Makefile`, `aws-deploy.sh` and local scripts. `codeved-react/` is the Compose entry point. The public catalogue matches its route and UI. | Preserve both entry points while deployment callers are being verified. Consolidation depends on migrating those callers. |
| Medium | `git ls-files server/node_modules` reports 1,885 tracked files. `.gitignore` already ignores modules and environment files. No environment files were found in the tracked inventory. | Remove vendored dependencies from the index after verifying clean lockfile installs. |
| Medium | `tests/judge.test.mjs` has seven top-level regression cases. CI has judge and Compose smoke jobs. `tests/benchmark.mjs` issues sequential requests. | Add automated browser coverage, retry and worker tests, then measure fixed concurrent workloads. |
| Low | The GitHub About website uses the Vercel address. Screenshots and demo files remain in Git. | Update the About field with repository administration access. Preserve historical assets unless their consumers are established. |

The public catalogue observation applies to the deployed client at the time of testing. Neither its build asset hash nor the ECS templates establish the active backend revision. Compare the release identifier and request IDs with origin access logs, target health, database connection telemetry, and ECS task/image metadata. The observation alone cannot distinguish an upstream timeout, connectivity, CORS, rate limiting, or a database delay.

A subsequent Playwright capture located the production catalogue request at `codeved-server.onrender.com/api/problems`. The desktop attempt ended with `net::ERR_ABORTED` before receiving an HTTP response and the page showed an error. Tablet and mobile attempts returned HTTP 200 with response-start times of 559 ms and 526 ms and displayed 25 cards. This identifies the observed browser-facing Render origin and narrows the production investigation. Available evidence does not establish the Render service tier, its database connectivity, or the reason the first fetch was aborted. See the [raw production capture](live-browser-2026-12-12.json).

Implementation review also found that the baseline bearer middleware accepted tokens signed for refresh. The revised middleware checks token purpose and accepts legacy untyped access tokens for compatibility. The regression suite covers both valid refresh and rejection of refresh credentials at an access-token route.

The 13 December production check reproduced the catalogue failure twice before the next request succeeded. The branch passed its initial hosted Linux Docker and browser validation. The public service still serves its separate release. [Deployment verification](DEPLOYMENT_VALIDATION.md)
