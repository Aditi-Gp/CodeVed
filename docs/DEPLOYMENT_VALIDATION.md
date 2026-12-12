# Deployment validation

The [testing branch](https://github.com/Aditi-Gp/CodeVed/tree/testing) is the review build for the queued worker architecture. The public website is a separate release. A passing clean-checkout workflow validates the repository's self-contained Compose deployment.

## Clean checkout and sandbox

[GitHub Actions run 49010739646](https://github.com/Aditi-Gp/CodeVed/actions/runs/49010739646) checked out the branch on a fresh Ubuntu runner, installed locked dependencies, built the sandbox image and application images, seeded MongoDB, and passed the API smoke and Chromium suites. It also ran the Linux container tests for seccomp, privilege restrictions, no network, isolated workspaces, memory and output limits, timeouts, and cleanup. The [testing guide](TESTING.md) gives the corresponding local commands.

The follow-up workflow exercises the local worker metrics and dashboard, then stops and restarts MongoDB within its disposable Compose project. Its first run exposed a catalogue request that waited for the driver's five-second server selection deadline after API readiness had already dropped. The catalogue now replies with HTTP 503 and a request ID as soon as the connection is known to be down. The test keeps its two-second request deadline and verifies that the same catalogue entries return after restart. [Initial outage run](https://github.com/Aditi-Gp/CodeVed/actions/runs/49011247457)

## Public release

The earlier public browser audit reproduced a catalogue failure on desktop. The Render request was aborted before receiving an HTTP response. Later requests loaded 25 problems. The origin logs, service tier and database telemetry were unavailable, so the root cause remains open. These observations are documented in the [engineering audit](ENGINEERING_AUDIT.md) and the [12 December browser capture](live-browser-2026-12-12.json).

On 13 December the catalogue document returned HTTP 200 at all three viewport sizes. The initial desktop and tablet API requests aborted before an HTTP response, and both views showed the catalogue error. The subsequent mobile request returned HTTP 200 after about 648 ms to response start, loaded 25 problems, and opened the editor. The viewport checks ran sequentially. Their order does not establish a viewport-specific problem. [13 December browser capture](live-browser-2026-12-13.json)

The branch was pushed for review and CI. The public service was not updated. The React retry and cancellation changes have local and CI coverage. Production confirmation will depend on identifying the deployed revision and comparing the catalogue request history after an approved rollout. The repository's older AWS task snapshots describe Fargate deployment artifacts. The live catalogue evidence points to Render, and the active AWS configuration was outside the verified scope.
