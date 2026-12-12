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

## Worker scaling at 50 clients

Three waves of 50 Python jobs per configuration used a fixed rotation of arithmetic, array, recursion, allocation and standard-library workloads. Each wave began with one warm-up. All configurations ran on the same Windows host, MongoDB instance and toolchains with two execution slots per worker process. Each configuration used a fresh database. The load generator ran on the same machine and configurations ran in ascending order. This measures scaling worker processes on one host. Multi-host and Docker throughput require separate measurements.

| Worker processes | Slots | Jobs/s | End-to-end p50 | End-to-end p95 | Queue p95 | Peak worker RSS | Peak worker CPU¹ | Failed jobs | Excess persisted records |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 2 | 5.33 | 4.40 s | 9.34 s | 6.91 s | 96 MiB | 31% | 0 | 0 |
| 2 | 4 | 6.73 | 3.46 s | 7.50 s | 5.52 s | 176 MiB | 37% | 0 | 0 |
| 4 | 8 | 6.26 | 3.81 s | 9.32 s | 6.57 s | 347 MiB | 54% | 0 | 0 |

¹ CPU is the sum of sampled Node worker process CPU, expressed as a share of one logical core. CPU and RSS exclude language subprocesses, MongoDB, the API and the load generator. Queue depth peaked at 44, 42 and 39 respectively. MongoDB held exactly 153 finished records with 153 distinct run tokens per configuration, including warm-ups.

Two workers improved throughput by **26.2%** and reduced p95 queue wait by **20.2%** versus one worker. Four workers reached all eight active slots, used more memory, and showed more variation across waves. Their pooled throughput was **17.5% above one worker** and below the two-worker configuration on this host. Throughput is completed jobs divided by the sum of measured wave durations. Percentiles pool the 150 measured jobs per configuration.

[One worker raw results](native-scaling-1w-2026-12-13.json) · [Two workers raw results](native-scaling-2w-2026-12-13.json) · [Four workers raw results](native-scaling-4w-2026-12-13.json)

```sh
export CODEVED_TEST_MONGO_URI=mongodb://127.0.0.1:27017
export CODEVED_TEST_HEADLESS_STACK=1 CODEVED_WORKER_CONCURRENCY=2
export CODEVED_RUN_RATE_LIMIT=3000 CODEVED_RUN_POLL_LIMIT=10000
export CODEVED_BENCH_LEVELS=50 CODEVED_BENCH_RUNS=3 CODEVED_BENCH_SAMPLES=50
export CODEVED_BENCH_LANGUAGES=python CODEVED_BENCH_VERIFY_PERSISTENCE=1
for workers in 1 2 4; do
  CODEVED_TEST_WORKERS="$workers" CODEVED_BENCH_OUTPUT="benchmarks/scaling-${workers}w.json" \
    node tests/local-stack.mjs benchmarks/concurrency.mjs || exit 1
done
```

## Worker termination and recovery

Four two-slot workers claimed eight judged Python jobs with a five-second fixture per job. The benchmark sent SIGKILL to the worker processes once all eight jobs were leased, started replacement workers, and waited for the original 30-second leases to expire naturally. The submission records and their idempotency keys were already durable in MongoDB. Recovery time runs from the start of worker termination to the persisted verdict timestamp and includes re-execution.

**8 of 8** interrupted jobs recovered. Median recovery was **35.52 s**, p95 was **35.55 s**, and MongoDB showed **zero duplicate persisted verdicts, zero missing records, and zero unrecovered jobs** at the experiment deadline. Each submission completed on its second attempt. This experiment used the native test runner. It does not measure a host or database failure. [Raw recovery results](native-recovery-2026-12-13.json)

Two fresh trials increased the total to **24 of 24 recovered**, with a pooled median of **35.80 s** and p95 of **41.55 s**. The per-trial medians were 35.52 s, 35.80 s, and 41.51 s. Every submission finished on its second attempt, and the three trials produced zero duplicate verdicts, missing records, or unrecovered jobs. The 30-second lease accounts for most of the wait. The remainder includes claim polling, process startup, the five-second Python fixture, and verdict persistence. [Second trial](native-recovery-2-2026-12-13.json) · [Third trial](native-recovery-3-2026-12-13.json)

```sh
CODEVED_TEST_MONGO_URI=mongodb://127.0.0.1:27017 node benchmarks/recovery.mjs
```

## Independent scaling repeats and four-worker profile

Two additional blocks ran 50 measured Python jobs per configuration, with one warm-up per configuration and a newly started service stack and database for every wave. Worker order was 4, 2, 1 in the first block and 1, 4, 2 in the second. Incomplete data from a Windows launcher exit was excluded. The affected configuration was restarted with fresh loopback ports. All 300 measured jobs finished, and the database audit found 51 successful records including warm-up in each of the six runs.

| Worker processes | First block jobs/s | Second block jobs/s | First block queue p95 | Second block queue p95 |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 3.10 | 3.64 | 13.87 s | 10.69 s |
| 2 | 6.27 | 4.20 | 6.23 s | 8.79 s |
| 4 | 6.41 | 4.91 | 5.40 s | 6.61 s |

In both repeats, four workers finished the batch faster than two. The initial four-worker throughput regression did not reproduce. At four workers, compile p95 rose from **498 to 785 ms** in the first block and from **647 to 1,013 ms** in the second. Run p95 rose from **318 to 610 ms** and from **437 to 733 ms**. The worker pool used about **344–346 MiB** of peak combined RSS, compared with **174 MiB** at two workers. Whole-host CPU averaged **98.8% and 90.1%** over the four-worker sampling windows, versus **94.2% and 89.8%** at two. This is consistent with CPU contention on the shared Windows host. The samples do not isolate child-process CPU, paging, or background load as the cause. Four workers reduced queue wait enough to offset slower individual stages in these repeats.

Reproduce using the scaling command above with `CODEVED_BENCH_RUNS=1`, a fresh invocation of the local stack for each row, and the stated worker orders. The raw readings include host CPU counters and memory and aggregate Node worker RSS.

- Block 1 raw results for [one worker](repeat-b1-1w-2026-12-13.json), [two workers](repeat-b1-2w-2026-12-13.json), and [four workers](repeat-b1-4w-2026-12-13.json)
- Block 2 raw results for [one worker](repeat-b2-1w-2026-12-13.json), [two workers](repeat-b2-2w-2026-12-13.json), and [four workers](repeat-b2-4w-2026-12-13.json)
