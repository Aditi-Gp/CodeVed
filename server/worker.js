import 'dotenv/config';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import Submission from './models/Submission.js';
import { pruneStoppedSandboxes, verifySandbox } from '../backend/executors/dockerWorkspace.js';
import { logger } from '../backend/utils/logger.js';
import { claim, expireJobs, finish, heartbeatMs, renew, retry } from './services/executionQueue.js';
import { judgeSubmission, verdicts } from './services/judgeSubmission.js';
import { executeRun } from './services/runCode.js';
import { workerDashboard } from './services/workerDashboard.js';

const trustedTest = process.env.NODE_ENV === 'test' && process.env.CODEVED_TRUSTED_LOCAL === '1';
mongoose.set('bufferCommands', false);
let stopping = false;
let lastDatabaseCheck = 0;
let active = 0;
const totals = {
  claims: 0, recoveries: 0, completed: 0, failed: 0, infrastructureAttempts: 0,
  processedAttempts: 0, processingMs: 0, queueMs: 0, terminalLatencyMs: 0,
};
const slots = Number(process.env.CODEVED_WORKER_CONCURRENCY || 2);
if (!Number.isSafeInteger(slots) || slots < 1 || slots > 16) throw new Error('Set worker concurrency between 1 and 16');

async function work() {
  while (!stopping) {
    try {
      const job = await claim();
      lastDatabaseCheck = Date.now();
      if (job) await processJob(job);
      else await delay(250);
    } catch (error) {
      logger.error('Worker could not process queue', { errorType: error.name });
      await delay(1000);
    }
  }
}

async function processJob(job) {
  active++;
  totals.claims++;
  if (job.recoveredLease) totals.recoveries++;
  const started = performance.now();
  const id = String(job._id);
  let heartbeat;
  const timer = setInterval(() => {
    heartbeat ??= renew(job).catch(error => {
      logger.error('Lease renewal failed', { jobId: id, errorType: error.name });
    }).finally(() => { heartbeat = undefined; });
  }, heartbeatMs);
  const queueMs = Date.now() - job.submittedAt.getTime();
  totals.queueMs += queueMs;
  let infrastructureFailure = false;
  try {
    const result = job.jobKind === 'judge'
      ? await judgeSubmission(job)
      : await executeRun(job.language, job.code, job.input);
    const infrastructure = result.kind === 'infrastructure' || result.verdict === verdicts.infrastructure;
    infrastructureFailure = infrastructure;
    const writeStart = performance.now();
    const updated = infrastructure ? await retry(job) : await finish(job, {
      ...result, timings: { ...result.timings, queueMs },
    });
    if (updated.modifiedCount && !infrastructure) {
      totals.completed++;
      totals.terminalLatencyMs += Date.now() - job.submittedAt.getTime();
      if (result.success === false || (result.verdict && result.verdict !== verdicts.accepted)) totals.failed++;
    }
    logger.info('Execution attempt ended', {
      jobId: id, queueMs, attempt: job.attempts, infrastructure,
      persistenceMs: performance.now() - writeStart, leaseHeld: Boolean(updated.modifiedCount),
    });
  } catch (error) {
    infrastructureFailure = true;
    logger.error('Execution result write failed', { jobId: id, errorType: error.name });
    await retry(job);
  } finally {
    if (infrastructureFailure) totals.infrastructureAttempts++;
    totals.processedAttempts++;
    totals.processingMs += performance.now() - started;
    active--;
    clearInterval(timer);
    await heartbeat;
  }
}

async function sweep() {
  let nextPrune = 0;
  while (!stopping) {
    try {
      await expireJobs();
      lastDatabaseCheck = Date.now();
    } catch (error) {
      logger.error('Job recovery failed', { errorType: error.name });
    }
    if (!trustedTest && Date.now() >= nextPrune) {
      nextPrune = Date.now() + 60000;
      await pruneStoppedSandboxes().catch(error => {
        logger.warn('Stopped sandbox cleanup failed', { errorType: error.name });
      });
    }
    await delay(1000);
  }
}

try {
  if (!trustedTest) await verifySandbox();
  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 5000, autoIndex: false, autoCreate: false,
  });
} catch (error) {
  logger.error('Worker initialization failed', { errorType: error.name });
  process.exit(1);
}

const health = createServer(async (req, res) => {
  if (req.url === '/dashboard') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(workerDashboard);
  }
  res.statusCode = !stopping && Date.now() - lastDatabaseCheck < 5000 ? 200 : 503;
  if (res.statusCode === 200 && req.url === '/metrics') {
    try {
      const queued = await Submission.countDocuments({ jobState: 'queued' }).maxTimeMS(1000);
      const { user, system } = process.cpuUsage();
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ queued, active, slots, rssBytes: process.memoryUsage.rss(), cpuMicros: user + system, totals }));
    } catch {
      res.statusCode = 503;
    }
  }
  res.end();
});
health.listen(Number(process.env.CODEVED_WORKER_HEALTH_PORT ?? 8090), '127.0.0.1', () => {
  console.log(`Worker health listening on port ${health.address().port}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { stopping = true; });

await Promise.all([sweep(), ...Array.from({ length: slots }, () => work())]);
health.close();
await mongoose.disconnect();
