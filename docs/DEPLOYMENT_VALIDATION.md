# Deployment validation

GitHub Actions validates the repository's self-contained Docker Compose deployment. Vercel's GitHub integration builds the public frontend from `main`. The public catalogue API responds from Render. The two provider releases can move independently.

## Clean checkout and sandbox

[GitHub Actions run 49010739646](https://github.com/Aditi-Gp/CodeVed/actions/runs/49010739646) checked out the branch on a fresh Ubuntu runner, installed locked dependencies, built the sandbox image and application images, seeded MongoDB, and passed the API smoke and Chromium suites. It also ran the Linux container tests for seccomp, privilege restrictions, no network, isolated workspaces, memory and output limits, timeouts, and cleanup. The [testing guide](TESTING.md) gives the corresponding local commands.

The follow-up workflow exercises the local worker metrics and dashboard, then stops and restarts MongoDB within its disposable Compose project. Its first run exposed a catalogue request that waited for the driver's five-second server selection deadline after API readiness had already dropped. The catalogue now replies with HTTP 503 and a request ID as soon as the connection is known to be down. The test keeps its two-second request deadline and verifies that the same catalogue entries return after restart. [Initial outage run](https://github.com/Aditi-Gp/CodeVed/actions/runs/49011247457)

## Public release

The earlier public browser audit reproduced a catalogue failure on desktop. The Render request was aborted before receiving an HTTP response. Later requests loaded 25 problems. The origin logs, service tier and database telemetry were unavailable, so the root cause remains open. These observations are documented in the [engineering audit](ENGINEERING_AUDIT.md) and the [12 December browser capture](live-browser-2026-12-12.json).

On 13 December the catalogue document returned HTTP 200 at all three viewport sizes. The initial desktop and tablet API requests aborted before an HTTP response, and both views showed the catalogue error. The subsequent mobile request returned HTTP 200 after about 648 ms to response start, loaded 25 problems, and opened the editor. The viewport checks ran sequentially. Their order does not establish a viewport-specific problem. [13 December browser capture](live-browser-2026-12-13.json)

The frontend displays a saved list while refreshing and continues to offer search when the API is unavailable. Returning visitors can use an unexpired browser copy. First visits on `codeved.org` can use the 25 public cards captured on 13 December. Problem details and judging continue to require their live services. The fallback addresses the catalogue's unavailable state while the origin failure itself remains under investigation.

Vercel reported a successful production deployment for merge commit `4e3cdd6`. [Vercel deployment](https://code-9b9901qoz-aditi-guptas-projects-9984a3a7.vercel.app) · [Merged-commit CI](https://github.com/Aditi-Gp/CodeVed/actions/runs/49013395710)

After deployment, Chromium loaded the live catalogue, all 25 cards, problem details, and the editor at desktop, tablet and mobile widths. Fresh browser sessions with simulated catalogue 503 responses displayed all 25 saved cards at all three widths. The simulation intercepted GET requests only inside the browser and left origin infrastructure unchanged. A public Python program returned `5` through the existing `exec.codeved.org` compiler endpoint. The test exercised the public UI and existing services. [Live browser capture](live-after-main-2026-12-13.json) · [Simulated outage capture](live-catalogue-outage-2026-12-13.json)

For a full backend rollout, provision and verify the Docker-capable worker against the target MongoDB before opting the Render API in with `CODEVED_RENDER_WORKER_CONFIGURED=1`. The Render compiler adapter also needs an explicit `CODEVED_QUEUE_API`. These startup checks prevent an automatic rebuild from accepting traffic with the legacy service configuration. The Render dashboard required sign-in, and the worker host and production database connection could not be verified. [Render deployment behavior](https://render.com/docs/deploys)
