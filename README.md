# CodeVed Online Judge

*[Code Ved](https://www.codeved.org/)
CodeVed is a React coding platform for C++, Python and Java. Run programs with custom input, or sign in to submit solutions against stored problem cases and review your results. [Live site](https://www.codeved.org/)

Express records jobs and results in MongoDB. A dedicated Node.js worker claims jobs with renewable leases and runs each attempt in a new, resource-limited Linux container. The judge compiles once per attempt, evaluates the cases, and persists the verdict before returning a final response. A submission key makes retries idempotent. React and Vite serve the UI through Nginx in Compose.
<img width="950" height="413" alt="image" src="https://github.com/user-attachments/assets/e4d918c0-5fe6-4a05-86ac-edc839e09ef0" />

![CodeVed editor showing a Python solution and passing public examples](docs/codeved-ui.png)

```mermaid
flowchart LR
    UI["Browser"] --> API["Express API"]
    UI --> Compiler["Compiler HTTP adapter"] --> API
    API -->|Enqueue or retrieve result| DB[("MongoDB jobs and verdicts")]
    DB -->|Lease| Worker["Execution worker"]
    Worker -->|Compile and run| Sandbox["Per-attempt Linux container"]
    Sandbox -->|Bounded output| Worker
    Worker -->|Persist verdict| DB
```

At 50 clients, an initial same-host Python benchmark reached **6.73 jobs/s** with two worker processes and **5.33 jobs/s** with one. Further independent runs show how much throughput varied. [Engineering report](docs/ENGINEERING_EVIDENCE.md) · [Architecture](docs/ARCHITECTURE.md) · [Benchmark results](benchmarks/README.md) · [Passing CI on main](https://github.com/Aditi-Gp/CodeVed/actions/workflows/ci.yml?query=branch%3Amain+is%3Asuccess)

## Run locally

Use Git, Docker with Linux containers, and Docker Compose v2.

```sh
git clone https://github.com/Aditi-Gp/CodeVed.git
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

## Improvements after the AlgoUniversity internship

I added the MongoDB execution queue, leased recovery, idempotent submissions, per-attempt Docker isolation, and worker metrics as independent follow-up work. The Linux sandbox checks, browser tests, scaling and recovery benchmarks, and the saved-catalogue fallback are also post-internship additions. [Evidence and attribution](docs/ENGINEERING_EVIDENCE.md)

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
