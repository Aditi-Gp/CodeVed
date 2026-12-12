import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import Submission from '../models/Submission.js';

export const legacyTestExecution = () => process.env.NODE_ENV === 'test' && process.env.CODEVED_INLINE_TEST === '1';
export const maxAttempts = 3;
const leaseMs = 30000;
export const heartbeatMs = leaseMs / 3;
const infrastructureResult = { kind: 'infrastructure', error: 'Execution service failed' };
const release = { leaseToken: '', leaseUntil: '' };

export function enqueue(data) {
  const now = Date.now();
  return Submission.create({
    ...data,
    jobState: 'queued', availableAt: new Date(now), jobDeadline: new Date(now + 180000),
    ...(data.jobKind === 'run' && { expiresAt: new Date(now + 900000) }),
  });
}

export const pending = job => ['queued', 'running'].includes(job.jobState);

export async function waitForResult(job, res, waitMs = 5000) {
  const deadline = Date.now() + waitMs;
  while (pending(job) && Date.now() < deadline && !res.destroyed) {
    await delay(200);
    job = await Submission.findById(job._id).select('jobState jobKind verdict result language').lean().orFail();
  }
  return job;
}

const claimable = now => ({
  $or: [{ jobState: 'queued', availableAt: { $lte: now } }, { jobState: 'running', leaseUntil: { $lte: now } }],
});

export async function claim() {
  const now = new Date();
  return Submission.findOneAndUpdate({ ...claimable(now), attempts: { $lt: maxAttempts }, jobDeadline: { $gt: now } }, [{
    $set: {
      recoveredLease: { $eq: ['$jobState', 'running'] },
      jobState: 'running', leaseToken: randomUUID(), leaseUntil: new Date(+now + leaseMs),
      attempts: { $add: [{ $ifNull: ['$attempts', 0] }, 1] },
    },
  }], { new: true, sort: { submittedAt: 1, _id: 1 }, updatePipeline: true }).lean();
}

const owner = job => ({ _id: job._id, jobState: 'running', leaseToken: job.leaseToken, leaseUntil: { $gt: new Date() } });

export function renew(job) {
  return Submission.updateOne(owner(job), { $set: { leaseUntil: new Date(Date.now() + leaseMs) } });
}

function finishUpdate(kind, result, dead) {
  const { verdict } = result;
  return {
    $set: {
      jobState: dead ? 'dead' : 'finished', result,
      ...(kind === 'judge' && {
        verdict, status: dead ? 'error' : verdict === 'Accepted' ? 'success' : 'failed',
      }),
    },
    $unset: { ...release, testCases: '', input: '', ...(kind === 'run' && { code: '' }) },
  };
}

const failedResult = kind => kind === 'judge'
  ? { verdict: 'Infrastructure Failure', results: [] }
  : infrastructureResult;

export function finish(job, result) {
  return Submission.updateOne(owner(job), finishUpdate(job.jobKind, result, false));
}

export function retry(job) {
  if (job.attempts >= maxAttempts) {
    return Submission.updateOne(owner(job), finishUpdate(job.jobKind, failedResult(job.jobKind), true));
  }
  return Submission.updateOne(owner(job), {
    $set: { jobState: 'queued', availableAt: new Date(Date.now() + 500 * 2 ** job.attempts) }, $unset: release,
  });
}

export async function expireJobs() {
  const now = new Date();
  await Promise.all(['judge', 'run'].map(jobKind => Submission.updateMany({
    jobKind,
    $and: [claimable(now), { $or: [{ attempts: { $gte: maxAttempts } }, { jobDeadline: { $lte: now } }] }],
  }, finishUpdate(jobKind, failedResult(jobKind), true))));
}
