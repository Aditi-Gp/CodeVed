import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from '../server/node_modules/mongoose/index.js';
import Submission from '../server/models/Submission.js';
import { enqueue } from '../server/services/executionQueue.js';

const uri = new URL(process.env.CODEVED_TEST_MONGO_URI);
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(uri.hostname), 'Use disposable local MongoDB');
uri.pathname = '/codeved_recovery_' + process.pid + '_' + Date.now();
const workers = [];
const workerCount = 4;
const slots = 2;
const jobCount = workerCount * slots;
const workspace = await mkdtemp(path.join(os.tmpdir(), 'codeved-recovery-'));

function startPool() {
  return Array.from({ length: workerCount }, () => {
    const child = spawn(process.execPath, ['server/worker.js'], {
      env: {
        ...process.env, MONGO_URI: uri.href, NODE_ENV: 'test', CODEVED_TRUSTED_LOCAL: '1',
        CODEVED_WORKER_HEALTH_PORT: '0', CODEVED_WORKER_CONCURRENCY: String(slots), EXECUTION_TIMEOUT: '15000',
        TMP: workspace, TEMP: workspace, TMPDIR: workspace,
      },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    const worker = { child, done: once(child, 'exit') };
    workers.push(worker);
    return worker;
  });
}

async function stopPool(pool) {
  await Promise.all(pool.map(async ({ child, done }) => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await done;
  }));
}

async function observe(predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  do {
    const records = await Submission.find({ jobKind: 'judge' }).sort({ _id: 1 }).lean();
    if (predicate(records)) return records;
    if (Date.now() >= deadline) return records;
    await delay(100);
  } while (true);
}

function percentile(values, p) {
  return values.length ? values[Math.ceil(values.length * p) - 1] : null;
}

function median(values) {
  if (!values.length) return null;
  return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
}

try {
  await mongoose.connect(uri.href, { serverSelectionTimeoutMS: 5000 });
  await Submission.init();
  const userId = new mongoose.Types.ObjectId();
  const problemId = new mongoose.Types.ObjectId();
  const initial = startPool();
  await Promise.all(Array.from({ length: jobCount }, () => enqueue({
    jobKind: 'judge', userId, problemId, problemName: 'Recovery fixture', idempotencyKey: randomUUID(),
    code: 'import time\ntime.sleep(5)\nprint(5)', language: 'python',
    testCases: [{ input: '', output: '5', isPublic: true }],
  })));
  const interrupted = await observe(records => records.length === jobCount && records.every(job => job.jobState === 'running'), 15000);
  assert.equal(interrupted.length, jobCount);
  assert.ok(interrupted.every(job => job.jobState === 'running' && job.attempts === 1), 'Wait for every original lease');
  const interruptedAt = Date.now();
  await stopPool(initial);
  const beforeRestart = await Submission.countDocuments({ jobKind: 'judge', jobState: 'running' });
  assert.equal(beforeRestart, jobCount);
  startPool();
  const final = await observe(records => records.length >= jobCount && records.every(job => ['finished', 'dead'].includes(job.jobState)), 55000);
  const samples = interrupted.map(original => {
    const matches = final.filter(job => job.idempotencyKey === original.idempotencyKey);
    const [record] = matches;
    return {
      submissionId: String(original._id),
      attempts: record?.attempts, verdict: record?.verdict, state: record?.jobState,
      reclaimedExpiredLease: record?.recoveredLease === true,
      resultRecords: matches.filter(job => job.verdict).length,
      recoveryMs: record?.verdict === 'Accepted' ? record.updatedAt.getTime() - interruptedAt : null,
    };
  });
  const times = samples.map(row => row.recoveryMs).filter(Number.isFinite).sort((a, b) => a - b);
  const result = {
    date: new Date().toISOString(), environment: { platform: os.platform(), node: process.version, cpu: os.cpus()[0]?.model },
    workerCount, slotsPerWorker: slots, interrupted: jobCount, recovered: times.length,
    medianRecoveryMs: median(times), p95RecoveryMs: percentile(times, 0.95),
    duplicateVerdicts: samples.reduce((sum, row) => sum + Math.max(0, row.resultRecords - 1), 0),
    missingRecords: samples.filter(row => !row.state).length,
    unrecoveredAtDeadline: jobCount - times.length, samples,
  };
  await writeFile(process.env.CODEVED_RECOVERY_OUTPUT || 'benchmarks/recovery-latest.json', JSON.stringify(result, null, 2) + '\n');
  console.log('Recovered', result.recovered, 'of', result.interrupted, 'median ms', result.medianRecoveryMs, 'p95 ms', result.p95RecoveryMs);
  assert.equal(final.length, jobCount);
  assert.equal(result.duplicateVerdicts, 0);
  assert.equal(result.unrecoveredAtDeadline, 0);
  assert.ok(samples.every(row => row.reclaimedExpiredLease && row.attempts === 2));
} finally {
  await stopPool(workers);
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await rm(workspace, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
}
