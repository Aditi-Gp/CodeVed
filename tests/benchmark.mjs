import assert from 'node:assert/strict';

const localUrl = (value) => {
  const url = new URL(value);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use a loopback test service');
  return url;
};

const runner = localUrl(process.env.CODEVED_RUNNER_URL || 'http://127.0.0.1:8000');
const api = localUrl(process.env.CODEVED_API_URL || 'http://127.0.0.1:5000');
const cpp = '#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b;}';
const repetitions = 15;
const warmup = 2;

async function measure(url, workload) {
  const samples = [];
  const failures = [];
  const batchStart = performance.now();
  for (let i = 0; i < repetitions + warmup + 1; i++) {
    try {
      const start = performance.now();
      const response = await fetch(url, { ...workload.options, signal: AbortSignal.timeout(30000) });
      const data = await response.json();
      assert.equal(response.status, 200);
      const durations = { clientMs: performance.now() - start, ...workload.durations(data) };
      samples.push({ phase: i === 0 ? 'first request' : i <= warmup ? 'warm-up' : 'measured', durations });
    } catch (error) {
      failures.push({ request: i + 1, error: error.message });
    }
  }
  const elapsedMs = performance.now() - batchStart;
  const measured = samples.filter(sample => sample.phase === 'measured');
  const percentiles = {};
  for (const key of Object.keys(measured[0]?.durations ?? {})) {
    const values = measured.map(sample => sample.durations[key]).sort((a, b) => a - b);
    const percentile = percent => Number(values[Math.ceil(percent * values.length) - 1].toFixed(1));
    percentiles[key] = { median: percentile(0.5), p95: percentile(0.95) };
  }
  console.log(JSON.stringify({
    workload: url.pathname,
    firstRequest: samples.find(sample => sample.phase === 'first request')?.durations,
    percentilesMs: percentiles,
    measuredSuccesses: measured.length,
    warmupRequests: warmup,
    requests: repetitions + warmup + 1,
    successfulRequests: samples.length,
    failures,
    successfulRequestsPerSecond: Number((samples.length / (elapsedMs / 1000)).toFixed(2)),
  }, null, 2));
  if (failures.length) process.exitCode = 1;
}

await measure(new URL('/run', runner), {
  options: {
    method: 'POST',
    body: JSON.stringify({ language: 'cpp', code: cpp, input: '2 3' }),
    headers: { 'Content-Type': 'application/json' },
  },
  durations: data => {
    assert.equal(data.output, '5');
    assert.ok(Number.isFinite(data.timings?.compilationMs) && Number.isFinite(data.timings?.runtimeMs));
    return { serverMs: data.executionTime, ...data.timings };
  },
});

await measure(new URL('/api/problems', api), {
  durations: data => {
    assert.ok(data.some(problem => problem.name === 'Sum of Two Numbers'));
    return {};
  },
});
