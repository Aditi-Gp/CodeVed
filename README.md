# CodeVed Online Judge

CodeVed is a React coding platform for C++, Python and Java. Run programs with custom input, or sign in to submit solutions against stored problem cases and review your results. [Live site](https://www.codeved.org/)

Express records jobs and results in MongoDB. A dedicated Node.js worker claims jobs with renewable leases and runs each attempt in a new, resource-limited Linux container. The judge compiles once per attempt, evaluates the cases, and persists the verdict before returning a final response. A submission key makes retries idempotent. React and Vite serve the UI through Nginx in Compose.

On the `testing` branch, GitHub Actions has built a clean Linux Compose stack and passed the sandbox checks and browser suite. In a separate same-host native benchmark at 50 clients, scaling from one to two worker processes raised successful throughput from **5.33 to 6.73 jobs/s** and lowered p95 queue wait from **6.91 to 5.52 s**. A controlled worker termination experiment recovered **8 of 8** interrupted submissions with zero duplicate persisted verdicts. The live site is a separately deployed release. [CI validation](https://github.com/Aditi-Gp/CodeVed/actions/runs/49010739646) · [Benchmark methodology and raw results](benchmarks/README.md)

## Run locally

Use Git, Docker with Linux containers, and Docker Compose v2.

```sh
git clone --branch testing --single-branch https://github.com/Aditi-Gp/CodeVed.git
cd CodeVed
docker compose build sandbox
docker compose up --build --wait
docker compose exec -T server node seed.js
```

Open [http://localhost](http://localhost), register, and find **Sum of Two Numbers** under **Problems**. Choose Python and submit:

```python
a, b = map(int, input().split())
print(a + b)
```

The verdict appears in the editor and the dashboard records the attempt. Use `docker compose down` when finished. Compose provides disposable loopback configuration. A worker requires Docker engine access, and the sample MongoDB and JWT settings are for local use.

## Verify and inspect

| Guide | Contents |
| --- | --- |
| [Architecture](docs/ARCHITECTURE.md) | Request flow, job lifecycle, API compatibility and deployment |
| [Security](docs/SECURITY.md) | Execution controls, trust boundaries and residual risks |
| [Testing](docs/TESTING.md) | Judge regression, queue integration, container checks, smoke and Playwright |
| [Benchmarks](benchmarks/README.md) | Reproducible workloads and machine-readable results |
| [Engineering audit](docs/ENGINEERING_AUDIT.md) | Original architecture, findings and remediation dependencies |
| [Engineering evidence](docs/ENGINEERING_EVIDENCE.md) | Verified results, open findings and defensible claims |
| [Deployment verification](docs/DEPLOYMENT_VALIDATION.md) | Clean checkout, hosted Docker validation and public site observations |
