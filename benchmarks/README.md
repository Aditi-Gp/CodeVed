# Execution benchmarks

`concurrency.mjs` drives the compiler HTTP route at 1, 5, 10, 25 and 50 simultaneous clients. It polls pending jobs and checks exact output. Each of three default repetitions warms up each language, then runs the configured tiers with at least 50 jobs per tier. Each measured job uses one of the fixed arithmetic, array, recursive, allocation or compilation-heavy fixtures. The script records the workload, each completed request, failures, deadlines, completed jobs per second, and nearest-rank p50, p90, p95 and p99.

Run against a disposable Compose stack on Linux with no unrelated traffic.

```sh
docker compose build sandbox
CODEVED_RUN_RATE_LIMIT=5000 CODEVED_RUN_POLL_LIMIT=30000 docker compose up --build --wait
CODEVED_BENCH_MODE=linux-docker CODEVED_BENCH_OUTPUT=benchmarks/linux-docker.json node benchmarks/concurrency.mjs
docker compose down
```

For worker metrics, run the benchmark against a host worker with a reachable loopback `CODEVED_BENCH_METRICS_URL`. The native integration harness supplies this automatically. Metrics are sampled once per second during batches and capture resident memory and CPU time of the Node worker, queue depth and active slots. They exclude compiler/runtime child processes, MongoDB, the Docker VM and the browser. For Docker-wide CPU and memory capture, run host monitoring separately and align its timestamps with the benchmark window. The result write duration is logged by the worker. It is included in HTTP end-to-end latency and reported separately in worker logs.

`queueMs` measures enqueue to the claim that produced the result. `startupMs` measures Docker startup and source staging, and is zero in native mode. Compilation and program timers include execution transport overhead. End-to-end includes HTTP, queueing, result persistence, and polling delay. Use a fresh target for each comparison, record the commit, container and compiler versions, and hold hardware, worker slot count, workloads and repetitions fixed. No compilation cache is implemented.

## Observed Windows run

[Raw results](windows-native-2026-12-12.json) contain one run with two native worker slots, one warm-up per language, and a single wave per tier. There were 273 measured jobs and three warm-ups, with no failed or timed-out jobs. This run used arithmetic, array, recursion and allocation fixtures. The machine was Windows x64 with an Intel Core i5-1035G1, eight logical CPUs and about 16 GiB RAM. Tools were Node 24.15.0, MongoDB 8.3, GCC 16.2.0, Python 3.14.4 and Java 21.0.12.1.

| Language | Clients | Jobs/s | End-to-end p50 | End-to-end p95 | Queue p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| C++ | 1 | 0.26 | 3.88 s | 3.88 s | 0.05 s |
| C++ | 10 | 0.57 | 7.36 s | 17.55 s | 11.69 s |
| C++ | 50 | 0.65 | 42.00 s | 74.50 s | 69.57 s |
| Python | 1 | 1.59 | 0.63 s | 0.63 s | 0.01 s |
| Python | 10 | 3.02 | 2.14 s | 3.30 s | 2.67 s |
| Python | 50 | 2.29 | 13.50 s | 19.75 s | 16.86 s |
| Java | 1 | 0.54 | 1.86 s | 1.86 s | 0.08 s |
| Java | 10 | 1.08 | 7.17 s | 9.27 s | 6.95 s |
| Java | 50 | 1.20 | 21.45 s | 39.71 s | 37.60 s |

At 50 clients, queue wait was the largest observed component for all three languages. C++ p95 compilation was 3.51 s at that tier. The single-sample tier establishes basic function. The earlier historical sequential run used different workloads and timing boundaries. This run has no pre-change match at 50 clients or container performance measurements.

## Matched five-client comparison

The [archived baseline](windows-baseline-2026-12-12.json) ran the compiler from commit `f66e415` with its listener bound to loopback. The [queued native run](windows-native-telemetry-2026-12-12.json) used the same Windows host, toolchains, HTTP client, five workload fixtures, one warm-up per language per repetition, and three waves of five clients per language. Each implementation completed 45 measured jobs. The comparison changes both queueing and maximum active execution. It isolates neither MongoDB overhead nor sandbox startup from the overall architecture change.

| Language | Baseline jobs/s | Queued jobs/s | Baseline p95 | Queued p95 |
| --- | ---: | ---: | ---: | ---: |
| C++ | 2.14 | 1.33 | 2.40 s | 5.22 s |
| Python | 10.26 | 3.98 | 0.54 s | 1.60 s |
| Java | 1.65 | 0.55 | 3.48 s | 9.20 s |

These p95 values use 15 pooled observations per language and implementation. The bounded two-slot configuration added latency at five clients for every language. Sampled worker peaks were two active slots, three queued jobs, 86.8 MiB resident memory and 17% of one CPU core. The sampling interval can miss short jobs, and these resource readings describe the Node worker process only. This comparison measures controlled native execution and gives no basis for a historical 70% improvement.

To reproduce, start the original `backend/index.js` from a separate checkout of `f66e415` with its listener restricted to loopback, then point the current benchmark at it with `CODEVED_RUNNER_URL`. For the queued comparison use the native harness. Set `CODEVED_BENCH_LEVELS=5`, `CODEVED_BENCH_SAMPLES=5` and `CODEVED_BENCH_RUNS=3` for each, and write each run to a different `CODEVED_BENCH_OUTPUT`. Keep the default five workloads.

To repeat the separate 273-job run with the native disposable harness, run the following from the repository root.

```sh
CODEVED_TEST_MONGO_URI=mongodb://127.0.0.1:27017 \
CODEVED_TEST_HEADLESS_STACK=1 CODEVED_WORKER_CONCURRENCY=2 \
CODEVED_BENCH_MODE=native CODEVED_RUN_RATE_LIMIT=1000 CODEVED_RUN_POLL_LIMIT=6000 \
CODEVED_BENCH_RUNS=1 CODEVED_BENCH_SAMPLES=1 CODEVED_BENCH_WORKLOADS=arithmetic,array,recursion,memory \
node tests/local-stack.mjs benchmarks/concurrency.mjs
```
