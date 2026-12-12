# Testing

Use Node.js 22 or later. Install locked dependencies and build the primary frontend.

```sh
npm ci --prefix backend
npm ci --prefix server
npm ci --prefix codeved-react
npm run build --prefix codeved-react
make lint
```

## Judge regression and queue integration

Start a disposable local MongoDB instance. These tests create and drop uniquely named databases. The judge regression uses `g++`, `python3`, `javac` and `java` on PATH for controlled native tests.

```sh
CODEVED_TEST_MONGO_URI=mongodb://127.0.0.1:27017 node --test tests/judge.test.mjs
CODEVED_TEST_MONGO_URI=mongodb://127.0.0.1:27017 node --test tests/queue.test.mjs
```

The judge suite covers authentication and token type, case privacy, persistence failure, distinct attempts, progress, timeouts, compile and runtime failures, all three languages, output caps and cleanup. The queue suite tests concurrent claim ownership, stale-owner fencing, backoff and terminal recovery. It kills and replaces a native worker and advances the lease timestamp in MongoDB to exercise the expired-lease transition without waiting 30 seconds. Worker termination with an active Docker container remains a separate validation.

## Container, smoke and browser tests

```sh
docker compose build sandbox
node --test tests/sandbox.test.mjs
docker compose up --build --wait
docker compose exec -T server node seed.js
node tests/smoke.mjs
node codeved-react/node_modules/@playwright/test/cli.js install chromium
node codeved-react/node_modules/@playwright/test/cli.js test --config=codeved-react/playwright.config.js
docker compose down
```

The container suite requires a disposable Linux Docker Engine. It checks effective user and network interfaces, sibling workspace visibility, cleanup, absent credentials/socket, finite time and output, bounded allocation, and the configured CPU, memory and PID controls through Docker inspection. It does not exercise a container escape or attempt to saturate a production host.

The smoke test checks built frontend routes, registration and sign-in, three languages, concurrent POST replay with a shared idempotency key, conflict on changed source, and owner-scoped verdict retrieval. The Playwright suite covers search, editing, judging, history and logout. It also checks viewport-specific navigation, invalid credentials, compiler and runtime errors, deadlines, session rejection and transient catalogue failures. Reports are written to `codeved-react/playwright-report/` and failure screenshots and traces to `codeved-react/test-results/`. The [CI workflow](../.github/workflows/ci.yml) uploads browser artifacts.

For an isolated native integration check on a host with the language toolchains and MongoDB, use the disposable loopback harness.

```sh
export CODEVED_TEST_MONGO_URI=mongodb://127.0.0.1:27017
node tests/local-stack.mjs tests/smoke.mjs
node tests/local-stack.mjs codeved-react/node_modules/@playwright/test/cli.js test --config=codeved-react/playwright.config.js
```

The harness starts the frontend preview, API, compiler adapter and separate worker. It removes its test database when the command ends. Its worker uses native execution, so a passing result does not validate Docker controls.

The worker exposes JSON at `http://127.0.0.1:8090/metrics` and a small operational view at `http://127.0.0.1:8090/dashboard` when started directly on the host. In Compose, these are accessible inside the worker container. Run `docker compose exec -T worker node -e 'fetch("http://127.0.0.1:8090/metrics").then(r=>r.text()).then(console.log)'` to view the snapshot. Queue depth is database-wide. Other values are per-worker since startup. The sampled end-to-end HTTP percentiles are in the benchmark results, and the dashboard reports the worker's enqueue-to-persist time.
