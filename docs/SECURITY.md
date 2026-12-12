# Execution security

The trust boundary is the per-attempt Linux container. The public API and compiler adapter have no Docker socket or toolchain in the Compose images. Only the worker manages Docker. Submitted code and stdin enter through the Docker CLI without host bind mounts or worker credentials. The judge sends one case's stdin at a time and keeps expected outputs outside the sandbox.

| Control | Configured behavior |
| --- | --- |
| Identity and privileges | UID/GID 10001, all Linux capabilities dropped, no-new-privileges, Docker's default seccomp profile when enabled by the daemon |
| Networking | Docker `none` network, no published sandbox ports |
| Filesystem | Read-only root, job-local tmpfs for source, artifacts and temporary files, no host volumes or Docker socket |
| Resource boundaries | One CPU, 384 MiB memory with no added swap allowance, 64 PIDs, no core dumps, bounded tmpfs, 1 MiB combined stdout/stderr by default |
| Deadlines and cleanup | Compilation and each process have deadlines. The container watchdog has a 90-second lifetime. The worker force-removes its container after each attempt and sweeps labelled stopped containers older than five minutes. |

The Docker daemon and worker host are trusted and require protection. Containers share a kernel and can be affected by kernel or runtime vulnerabilities. Default seccomp depends on the Docker host configuration. The worker's socket access is effectively host administrator access. Place worker hosts away from public API workloads and keep engine and kernel patched. gVisor or a microVM runtime is an option for additional isolation after compatibility and overhead testing.

Cases in a submission share the same workspace and sandbox. State written by a program can affect its later cases. Public output is capped for feedback, and private case diagnostics are suppressed. Running jobs may survive a worker crash until the container watchdog ends them. A daemon outage can delay cleanup. Container start failure and cleanup failure enter the worker retry path. Host-wide saturation, distributed admission control, persistent DOS across many identities and kernel escape resistance remain unverified.

The test-only native runner requires both `NODE_ENV=test` and `CODEVED_TRUSTED_LOCAL=1`. It is used for controlled, trusted fixtures. It provides process deadlines and an output cap and shares the local OS account. The separate `CODEVED_INLINE_TEST=1` flag preserves the original path for the existing regression suite. Neither flag belongs in a shared environment.

The access-token middleware accepts new explicitly typed access tokens and untyped legacy access tokens. Refresh tokens must go through the refresh endpoint. The API requires a configured JWT secret at startup. The frontend keeps tokens in local storage, so successful same-origin script execution could expose them. Compose database and JWT defaults are for a disposable loopback stack.

See [Testing](TESTING.md) for the distinction between native checks, container checks and tests of actual public routes. No containment percentage is established.
