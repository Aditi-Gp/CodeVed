import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import os from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

const endpoint = new URL('/run', process.env.CODEVED_RUNNER_URL || 'http://127.0.0.1:8000');
const metrics = (process.env.CODEVED_BENCH_METRICS_URL || '').split(',').filter(Boolean).map(url => new URL(url));
for (const url of [endpoint, ...metrics]) {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use loopback services');
}
const levels = (process.env.CODEVED_BENCH_LEVELS || '1,5,10,25,50').split(',').map(Number);
const runs = Number(process.env.CODEVED_BENCH_RUNS || 3);
const minimum = Number(process.env.CODEVED_BENCH_SAMPLES || 50);
const languages = (process.env.CODEVED_BENCH_LANGUAGES || 'cpp,python,java').split(',');
assert.ok([runs, minimum, ...levels].every(value => Number.isSafeInteger(value) && value > 0));
assert.ok(languages.every(language => ['cpp', 'python', 'java'].includes(language)));

const workloads = {
  arithmetic: {
    input: '2 3', expected: '5',
    cpp: '#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b;}',
    python: 'a,b=map(int,input().split());print(a+b)',
    java: 'public class Main { public static void main(String[] a) { var s=new java.util.Scanner(System.in); System.out.println(s.nextInt()+s.nextInt()); } }',
  },
  array: {
    input: '3 '.repeat(16384).trim(), expected: '49152',
    cpp: '#include <iostream>\n#include <vector>\n#include <numeric>\nint main(){std::vector<int> v; int x;while(std::cin>>x)v.push_back(x);std::cout<<std::accumulate(v.begin(),v.end(),0);}',
    python: 'print(sum(list(map(int,input().split()))))',
    java: 'public class Main { public static void main(String[] a) throws Exception { var line=new java.io.BufferedReader(new java.io.InputStreamReader(System.in)).readLine(); System.out.println(java.util.Arrays.stream(line.split(" ")).mapToInt(Integer::parseInt).sum()); } }',
  },
  recursion: {
    input: '', expected: '317811',
    cpp: '#include <iostream>\nint fib(int n){return n<2?n:fib(n-1)+fib(n-2);}int main(){std::cout<<fib(28);}',
    python: 'def fib(n): return n if n<2 else fib(n-1)+fib(n-2)\nprint(fib(28))',
    java: 'public class Main { static int fib(int n){return n<2?n:fib(n-1)+fib(n-2);} public static void main(String[] a){System.out.println(fib(28));} }',
  },
  memory: {
    input: '', expected: '16777216',
    cpp: '#include <iostream>\n#include <vector>\nint main(){std::vector<char> bytes(16777216,1);std::cout<<bytes.size();}',
    python: 'print(len(bytearray(16777216)))',
    java: 'public class Main { public static void main(String[] a){System.out.println(new byte[16777216].length);} }',
  },
  compile: {
    input: '', expected: '56',
    cpp: '#include <bits/stdc++.h>\nint main(){std::vector<int> v(8); std::iota(v.begin(), v.end(), 0); std::cout << 2*std::accumulate(v.begin(), v.end(), 0);}',
    python: 'from itertools import permutations\nprint(sum(1 for a,b in permutations(range(8),2)))',
    java: 'import java.util.stream.*; public class Main { public static void main(String[] a){System.out.println(IntStream.range(0,8).map(i -> (int)IntStream.range(0,8).filter(j -> i != j).count()).sum());} }',
  },
};
const selected = (process.env.CODEVED_BENCH_WORKLOADS || 'arithmetic,array,recursion,memory,compile').split(',');
assert.ok(selected.every(key => Object.hasOwn(workloads, key)));

async function job(language, workload) {
  const { input, expected, [language]: code } = workloads[workload];
  const start = performance.now();
  let status;
  let polls = 0;
  const signal = AbortSignal.timeout(195000);
  try {
    let response = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language, code, input }), signal,
    });
    let data = await response.json();
    while (response.status === 202) {
      await delay(2000, undefined, { signal });
      polls++;
      response = await fetch(endpoint, { headers: { 'X-Run-Token': data.runToken }, signal });
      data = await response.json();
    }
    status = response.status;
    assert.equal(status, 200, data.error);
    assert.equal(data.output, expected);
    return { workload, polls, endToEndMs: performance.now() - start, executionMs: data.executionTime, ...data.timings };
  } catch (error) {
    return { workload, polls, endToEndMs: performance.now() - start, status, timeout: status === 408 || signal.aborted, error: error.message };
  }
}

function percentiles(samples, key) {
  const values = samples.map(sample => sample[key]).filter(Number.isFinite).sort((a, b) => a - b);
  if (!values.length) return undefined;
  return Object.fromEntries([50, 90, 95, 99].map(p => ['p' + p, values[Math.ceil(p / 100 * values.length) - 1]]));
}

async function sampleWorkers(controller, readings, start) {
  try {
    while (!controller.signal.aborted) {
      const cpu = os.cpus().reduce((sum, { times }) => {
        sum.idle += times.idle;
        sum.total += Object.values(times).reduce((total, time) => total + time, 0);
        return sum;
      }, { idle: 0, total: 0 });
      const workers = await Promise.all(metrics.map(async target => {
        const response = await fetch(target, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(1800)]) });
        assert.ok(response.ok, 'Worker metrics unavailable');
        return response.json();
      }));
      readings.push({
        offsetMs: performance.now() - start, workers, queued: Math.max(...workers.map(worker => worker.queued)),
        hostCpuIdleMs: cpu.idle, hostCpuTotalMs: cpu.total, hostUsedBytes: os.totalmem() - os.freemem(),
        ...Object.fromEntries(['active', 'slots', 'rssBytes', 'cpuMicros'].map(key => [
          key, workers.reduce((sum, worker) => sum + worker[key], 0),
        ])),
      });
      await delay(1000, undefined, { signal: controller.signal });
    }
  } catch (error) {
    if (!controller.signal.aborted) readings.push({ offsetMs: performance.now() - start, error: error.message });
  }
}

const batches = [];
for (const language of languages) {
  for (let run = 1; run <= runs; run++) {
    const warmup = await job(language, selected[0]);
    for (const concurrency of levels) {
      const start = performance.now();
      const samples = [];
      const readings = [];
      const controller = new AbortController();
      const sampling = metrics.length && sampleWorkers(controller, readings, start);
      const count = Math.max(concurrency, minimum);
      await Promise.all(Array.from({ length: concurrency }, async (_, lane) => {
        for (let index = lane; index < count; index += concurrency) {
          samples[index] = await job(language, selected[index % selected.length]);
        }
      }));
      controller.abort();
      await sampling;
      const successes = samples.filter(sample => !sample.error);
      const seconds = (performance.now() - start) / 1000;
      batches.push({
        language, run, concurrency, warmup, samples, workerReadings: readings,
        requestsPerSecond: samples.length / seconds, jobsPerSecond: successes.length / seconds,
        failureRate: 1 - successes.length / samples.length,
        timeoutRate: samples.filter(sample => sample.timeout).length / samples.length,
        percentiles: Object.fromEntries(['endToEndMs', 'executionMs', 'queueMs', 'startupMs', 'compilationMs', 'runtimeMs']
          .map(key => [key, percentiles(successes, key)])),
      });
      console.log(language, 'run', run, 'clients', concurrency, 'successes', successes.length + '/' + samples.length);
    }
  }
}

let persistence;
if (process.env.CODEVED_BENCH_VERIFY_PERSISTENCE === '1') {
  const uri = new URL(process.env.MONGO_URI);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(uri.hostname) && /^\/codeved_stack_\d+_\d+$/.test(uri.pathname));
  const { default: mongoose } = await import('../server/node_modules/mongoose/index.js');
  const { default: Submission } = await import('../server/models/Submission.js');
  await mongoose.connect(uri.href, { autoIndex: false, autoCreate: false });
  try {
    const expected = batches.reduce((sum, batch) => sum + batch.samples.length, 0) + languages.length * runs;
    const persisted = await Submission.countDocuments({ jobKind: 'run' });
    const finished = await Submission.countDocuments({ jobKind: 'run', jobState: 'finished', 'result.success': true });
    const distinctTokens = (await Submission.distinct('runToken', { jobKind: 'run' })).length;
    persistence = { expected, persisted, finished, distinctTokens, excessRecords: Math.max(0, persisted - expected) };
    if (finished !== expected || distinctTokens !== expected || persisted !== expected) process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

await writeFile(process.env.CODEVED_BENCH_OUTPUT || 'benchmarks/latest.json', JSON.stringify({
  date: new Date().toISOString(), environment: {
    platform: os.platform(), release: os.release(), arch: os.arch(), node: process.version,
    logicalCpus: os.cpus().length, cpu: os.cpus()[0]?.model, totalMemoryBytes: os.totalmem(),
    workerConcurrency: process.env.CODEVED_WORKER_CONCURRENCY,
    workerCount: metrics.length || undefined,
    mode: process.env.CODEVED_BENCH_MODE || 'unspecified',
  }, levels, runs, minimum, languages, selected, persistence, batches,
}, null, 2) + '\n');
if (batches.some(batch => batch.failureRate || batch.warmup.error)) process.exitCode = 1;
