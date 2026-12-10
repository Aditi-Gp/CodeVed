# CodeVed Online Judge

CodeVed runs C++, Python and Java in a browser-based compiler and judges signed-in solutions against problem test cases. [Live demo](https://www.codeved.org/)

## Run from a clean clone

Install Git and Docker with Linux containers and Docker Compose v2. Run these commands at the repository root.

```sh
git clone https://github.com/Aditi-Gp/CodeVed.git
cd CodeVed
docker compose up --build --wait
docker compose exec -T server node seed.js
```

Open [http://localhost](http://localhost), register, sign out and sign in, then open **Problems** and choose **Sum of Two Numbers**. Select Python and submit:

```python
a, b = map(int, input().split())
print(a + b)
```

The verdict should be **Accepted**. Open the dashboard to see the attempt in recent activity. Stop the stack with `docker compose down`.

Compose supplies local defaults. A root `.env` can override `MONGO_URI`, `JWT_SECRET`, `EXECUTION_TIMEOUT`, `COMPILATION_TIMEOUT`, and `MAX_OUTPUT_SIZE`. The frontend API URLs are build arguments named `VITE_API_SERVER_URL` and `VITE_EXECUTION_BACKEND_URL`. Use local defaults only with this loopback-bound demo.

## Services and deployment

| Path | Role |
| --- | --- |
| `codeved-react/` | React and Vite frontend. Its multipage build matches the routes and UI observed on the live demo. Compose serves this build through Nginx. |
| `server/` | Express API on port 5000. Handles authentication, problems, judging, submission history, and dashboard analytics. |
| `backend/` | Express compiler on port 8000 for `POST /run`. Both Node services import these language executors. |
| `frontend/` | Earlier React SPA used by the older local scripts and frontend image target in the AWS build tooling. |
| `docker-compose.yml` | Local stack with MongoDB and the three application services. |
| `Makefile`, `aws-deploy.sh`, `aws-task-definitions/` | Image build and ECS deployment artifacts. Establish a running deployment's revision using its frontend release identifier and ECS task definition and image digests. |

Root screenshots, the demo video, and `startup.txt` are reference artifacts outside the current Compose build. The optional AI explanation feature uses `OPENAI_API_KEY`. Core judging works without an AI key.

### From editor to verdict

1. A signed-in client sends source and language to `POST /api/submit/:problemId`. The API loads the suite from MongoDB and compiles the program once.
2. The API runs each case in a child process with stdin piped from the case. It compares trimmed stdout with the expected output. The first failure determines the verdict. Missing, empty, or malformed suites produce an infrastructure failure.
3. The API writes one MongoDB submission per attempt before responding with a verdict and a submission ID. The owner can retrieve it with `GET /api/submit/:submissionId`. A failed write returns HTTP 503. Progress counts stored attempts and distinct problem IDs with an Accepted attempt.
4. Problem detail and submission feedback include cases explicitly marked `isPublic: true`. Existing unmarked cases are private by default. The seed command inserts sample problems without overwriting existing rows.

### Execution boundary

Each job has its own temporary directory. Both services run programs as child processes under their service account. The runner applies separate compilation and per-case wall-clock deadlines and one combined stdout/stderr byte cap per process. On Linux it terminates the process group. On Windows it terminates the direct child. The job removes its temporary directory before the HTTP handler responds. Java also gets a JVM heap and metaspace limit.

Compose creates containers for services. Judge code executes inside the API container with the API account's filesystem and network permissions. There is no per-job container, OS-level memory or CPU quota, isolated network, durable queue, or recovery of in-flight jobs after service exit. Use this stack for trusted local examples. A separate execution service with no database credentials would reduce the API's exposure. Per-job containers or microVMs would add stronger boundaries at the cost of orchestration and startup overhead.

## Run the checks

### Regression suite

Use Node.js 22 or later, MongoDB, `g++`, `python3`, and JDK 17 or later on PATH. Point the suite at a disposable local MongoDB instance. It creates and drops a uniquely named test database.

```sh
npm ci --prefix backend
npm ci --prefix server
CODEVED_TEST_MONGO_URI=mongodb://127.0.0.1:27017 node --test tests/judge.test.mjs
```

PowerShell equivalent for the last line:

```powershell
$env:CODEVED_TEST_MONGO_URI = 'mongodb://127.0.0.1:27017'
node --test tests/judge.test.mjs
```

### Clean-stack smoke test

Run with Node.js 22 or later from the repository root.

```sh
docker compose up --build --wait
docker compose exec -T server node seed.js
node tests/smoke.mjs
docker compose down
```

The smoke test verifies page titles and built assets, then registers and signs in to the local API, submits C++, retrieves its saved verdict, and runs Python through the compiler endpoint. The [GitHub Actions workflow](.github/workflows/ci.yml) runs both suites on pull requests and pushes to `main`. A run's details identify the tested commit.

## Local timing sample

Measured 10 December 2026 on the P1 working tree based on `ab6c7a439ad2f142b00cb32a1c817dad386ae1a4`. The host was Windows x64 with an Intel Core i5-1035G1, eight logical processors, 16 GiB RAM, Node 24.15.0, GCC 16.2.0, and MongoDB 8.3. One loopback HTTP client sent requests sequentially. Each workload had one first request after startup, two warm-up requests, and 15 measured requests. The compiler workload adds two integers in C++. The API workload reads the five seeded problems.

| Measurement | First request | Warm median | Warm p95 |
| --- | ---: | ---: | ---: |
| C++ client round trip | 1,332 ms | 1,087 ms | 1,300 ms |
| C++ server handling | 1,237 ms | 1,079 ms | 1,297 ms |
| C++ compilation | 1,106 ms | 955 ms | 1,172 ms |
| C++ program execution | 119 ms | 108 ms | 132 ms |
| Problem list client round trip | 25.1 ms | 5.6 ms | 6.8 ms |

Each workload returned 18 successes and zero failures. Batch throughput, including the first and warm-up requests, was 0.93 requests/s for C++ and 147.62 requests/s for the problem list. The sequential workload permitted at most one active program execution. There is no application job queue, and the test did not measure OS scheduling delay. The compiler displays server handling time, which includes workspace setup, compilation, execution, and cleanup. The loopback client timing also includes HTTP overhead and response parsing.

To reproduce after starting and seeding a local stack, run `node tests/benchmark.mjs`. These are local first-use observations. The reviewed material supplied no comparable baseline, concurrent-execution trace, or containment records for the earlier 70%, 50+, and 197-of-200 claims.
