import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from '../server/node_modules/mongoose/index.js';
import Submission from '../server/models/Submission.js';
import { claim, enqueue, expireJobs, finish, maxAttempts, renew, retry } from '../server/services/executionQueue.js';

const uri = new URL(process.env.CODEVED_TEST_MONGO_URI);
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(uri.hostname));
uri.pathname = '/codeved_queue_' + process.pid + '_' + Date.now();
const run = () => enqueue({ jobKind: 'run', runToken: randomUUID(), code: 'print(5)', language: 'python' });
const stale = job => Submission.updateOne({ _id: job._id }, { $set: { leaseUntil: new Date(0) } });

before(async () => {
  await mongoose.connect(uri.href, { serverSelectionTimeoutMS: 5000 });
  await Submission.init();
});
after(async () => {
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test('an expired lease can be claimed once and stale owners cannot write or renew', async () => {
  await run();
  const first = await claim();
  assert.equal(first.recoveredLease, false);
  assert.equal((await renew(first)).matchedCount, 1);
  await stale(first);
  const claims = (await Promise.all([claim(), claim(), claim()])).filter(Boolean);
  assert.equal(claims.length, 1);
  const [second] = claims;
  assert.equal(second.attempts, 2);
  assert.equal(second.recoveredLease, true);
  assert.notEqual(second.leaseToken, first.leaseToken);
  assert.equal((await finish(first, { output: 'stale' })).matchedCount, 0);
  assert.equal((await renew(first)).matchedCount, 0);
  assert.equal((await finish(second, { output: '5' })).matchedCount, 1);
  const saved = await Submission.findById(second._id).lean();
  assert.equal(saved.result.output, '5');
  assert.equal(saved.jobState, 'finished');
  assert.equal(saved.code, undefined);
});

test('retry backs off and the recovery sweep dead-letters a final expired lease', async () => {
  await run();
  const first = await claim();
  assert.equal((await retry(first)).matchedCount, 1);
  assert.equal(await claim(), null);
  await Submission.updateOne({ _id: first._id }, { $set: { availableAt: new Date(0), attempts: maxAttempts - 1 } });
  const final = await claim();
  assert.equal(final.attempts, maxAttempts);
  await stale(final);
  await expireJobs();
  assert.equal(await claim(), null);
  const saved = await Submission.findById(final._id).lean();
  assert.equal(saved.jobState, 'dead');
  assert.equal(saved.result.kind, 'infrastructure');
});

test('a queued job past its deadline is reconciled without running', async () => {
  const job = await run();
  await Submission.updateOne({ _id: job._id }, { $set: { jobDeadline: new Date(0) } });
  assert.equal(await claim(), null);
  await expireJobs();
  assert.equal((await Submission.findById(job._id)).jobState, 'dead');
});

test('a replacement worker persists the job after its first worker is killed', { timeout: 30000 }, async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'codeved-worker-recovery-'));
  let worker;
  let stopped;
  function startWorker() {
    worker = spawn(process.execPath, ['server/worker.js'], {
      env: {
        ...process.env, MONGO_URI: uri.href, NODE_ENV: 'test', CODEVED_TRUSTED_LOCAL: '1',
        CODEVED_WORKER_HEALTH_PORT: '0', CODEVED_WORKER_CONCURRENCY: '1', EXECUTION_TIMEOUT: '15000',
        TMP: workspace, TEMP: workspace, TMPDIR: workspace,
      },
      stdio: 'ignore',
    });
    stopped = once(worker, 'exit');
  }

  async function expectState(job, state) {
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      assert.equal(worker.exitCode, null, 'Worker exited before the expected transition');
      const saved = await Submission.findById(job._id).lean();
      if (saved.jobState === state) return saved;
      await delay(100);
    }
    assert.fail('Job did not reach ' + state);
  }

  try {
    const job = await enqueue({
      jobKind: 'run', runToken: randomUUID(), language: 'python', code: 'import time\ntime.sleep(5)\nprint("recovered")',
    });
    startWorker();
    const first = await expectState(job, 'running');
    assert.equal(first.attempts, 1);
    worker.kill('SIGKILL');
    await stopped;
    assert.equal((await Submission.findById(job._id)).jobState, 'running');
    await stale(first);
    startWorker();
    const final = await expectState(job, 'finished');
    assert.equal(final.attempts, 2);
    assert.equal(final.result.output, 'recovered');
  } finally {
    if (worker?.exitCode === null && worker.signalCode === null) worker.kill();
    if (stopped) await stopped;
    await rm(workspace, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
  }
});
