# Execution architecture

The initial architecture and investigation are in [Engineering audit](ENGINEERING_AUDIT.md). This diagram describes the current working tree and the Compose configuration.

```mermaid
flowchart LR
    UI[React and Vite client] -->|JWT and optional idempotency key| API[Express API]
    UI -->|custom source and stdin| Proxy[Compiler HTTP adapter]
    Proxy -->|enqueue and capability-token reads| API
    API -->|queued job or historical record| DB[(MongoDB)]
    Worker[Execution worker] -->|claim, renew, finalize| DB
    Worker -->|privileged control plane| Engine[Linux Docker Engine]
    Engine -->|new container each attempt| Sandbox[Compile and execute in tmpfs]
    Sandbox -->|bounded stdout and stderr| Worker
    DB -->|owner-scoped verdict or custom-run result| API
    API -->|final response or 202 with poll reference| UI
```

The judge snapshots the problem suite at enqueue. The worker compiles once per attempt and runs public cases before private cases. It writes only public case feedback. The MongoDB submission document holds both the job and the verdict, so finalizing work and publishing it to progress or history share a single atomic write. Mongoose builds the queue indexes during startup. Records created before the queue retain their stored verdict and remain readable. Pending submissions are excluded from progress and recent activity until a verdict is stored. Custom runs have a separate capability token in the same collection and are excluded from user history.

The worker has two execution slots by default. Each job uses a random lease token with a 30-second lease and ten-second heartbeats. Completion, retry and heartbeat updates require a current lease. An expired lease can be claimed by a different worker. Infrastructure failures use exponential backoff across three attempts. After the retry budget or queue deadline is reached, the sweep records a terminal failure. Claims are eligible for three minutes. The sandbox has a separate watchdog to halt an active attempt. Execution is at-least-once when a worker fails. Fenced writes prevent stale attempts from overwriting a final result.

With regular heartbeats, a crash leaves roughly 20–30 seconds before the active lease expires, plus worker polling, any queue delay, and re-execution. Shorter leases reduce failover time and make transient database delays or long process pauses more likely to trigger redundant execution. Longer leases tolerate longer interruptions and increase the time users wait after a crash. The recovery benchmark kills workers shortly after the initial leases are claimed, so it measures near the upper end of that detection window. [Recovery methodology](../benchmarks/README.md#worker-termination-and-recovery)

Both original POST routes return the existing result shape when the worker completes within about five seconds. A slower result returns HTTP 202. The client polls `GET /api/submit/:id/result` with the owner's JWT or `GET /run` with the opaque `X-Run-Token`. For judged submissions, an optional `Idempotency-Key` deduplicates concurrent or retried requests for the same user and payload. Reusing a key with different source, language or problem returns 409. Without a key, each request represents a new attempt. Custom runs expire after 15 minutes through a MongoDB TTL index.

The API exposes MongoDB readiness at `/health`. Worker readiness checks Docker and the local sandbox image at startup and tracks MongoDB polling afterward. The worker exposes loopback-only metrics for active slots, queue depth, resident worker memory and worker CPU usage. Structured execution logs include attempt, lease ownership, queue wait and result-write duration. Database connectivity, the Docker daemon, worker availability and browser-to-API connectivity are distinct failure boundaries. The worker connects with automatic index creation disabled. A scoped worker identity can use `find` and `update` on the submissions collection after the API creates the indexes.

## Deployment artifacts

Compose serves `codeved-react/`. The older React SPA remains in `frontend/` because the Makefile and deployment scripts still reference it. Both clients understand queued results. The archived ECS task definitions describe Fargate with `awsvpc`, health checks and the `awslogs` driver. API and compiler templates refer to some settings via ECS secret references. These files do not identify the deployed revision, the actual IAM policy, load balancer, subnets or security groups, MongoDB connectivity, resource utilization, or operating cost.

The Docker worker needs a trusted Linux Docker control plane. An ECS Fargate task cannot reuse the Compose host Docker socket design. An AWS rollout requires a dedicated worker host or a different isolation service, scoped database identities, validated secret references, identified release artifacts, and staging validation. The existing deployment scripts predate the worker, use mutable image tags, and require a planned migration before they can deploy this architecture. Production infrastructure and its credentials were outside this implementation. [Fargate task constraints](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-tasks-services.html)
