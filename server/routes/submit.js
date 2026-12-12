import express from 'express';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import Problem from '../models/Problem.js';
import Submission from '../models/Submission.js';
import { isLanguageSupported } from '../../backend/executors/index.js';
import { logger } from '../../backend/utils/logger.js';
import { authenticate } from '../middleware/auth.js';
import { judgeSubmission, verdicts } from '../services/judgeSubmission.js';
import { enqueue, legacyTestExecution, pending, waitForResult } from '../services/executionQueue.js';
import { runStatuses } from '../services/runCode.js';
import { rateLimiters } from '../middleware/rateLimiter.js';

const router = express.Router();

function sendRun(res, job, requestId, runToken) {
  if (pending(job)) return res.status(202).json({ runToken, requestId });
  return res.status(runStatuses[job.result.kind] ?? 200).json({
    ...job.result, language: job.language, requestId,
  });
}

router.post('/run/custom', rateLimiters.compiler, async (req, res) => {
  const { language = 'cpp', code, input = '' } = req.body ?? {};
  if (!isLanguageSupported(language) || typeof code !== 'string' || !code.trim() ||
      Buffer.byteLength(code) > 100 * 1024 || typeof input !== 'string' || Buffer.byteLength(input) > 100 * 1024) {
    return res.status(400).json({ success: false, error: 'Provide a supported language and source and input up to 100 KB each', requestId: req.id });
  }
  const runToken = randomUUID();
  try {
    const job = await enqueue({ jobKind: 'run', runToken, language: language.toLowerCase(), code, input });
    return sendRun(res, await waitForResult(job, res), req.id, runToken);
  } catch (error) {
    logger.error('Compiler job could not be recorded', { requestId: req.id, errorType: error.name });
    return res.status(503).json({ success: false, error: 'Execution service failed', requestId: req.id });
  }
});

router.get('/run/custom', rateLimiters.poll, async (req, res) => {
  const runToken = req.get('X-Run-Token');
  if (!/^[0-9a-f-]{36}$/.test(runToken ?? '')) return res.sendStatus(404);
  const job = await Submission.findOne({ jobKind: 'run', runToken }).select('jobState language result').lean();
  if (!job) return res.sendStatus(404);
  res.set('Cache-Control', 'no-store');
  return sendRun(res, job, req.id, runToken);
});

function sendSubmission(res, submission, requestId) {
  const submissionId = String(submission._id);
  if (pending(submission)) {
    res.set('Retry-After', '1');
    return res.status(202).json({ submissionId, state: submission.jobState, requestId });
  }
  const infrastructureFailure = submission.verdict === verdicts.infrastructure;
  return res.status(infrastructureFailure ? 503 : 200).json({
    submissionId, verdict: submission.verdict, results: submission.result?.results ?? [],
    language: submission.language, requestId, timings: submission.result?.timings,
    ...(infrastructureFailure && { error: 'The judge could not complete this submission' }),
  });
}

router.post('/:id', authenticate, rateLimiters.execution, async (req, res) => {
  const { id } = req.params;
  const { code, language = 'cpp' } = req.body ?? {};
  const requestId = req.id;

  if (!mongoose.isObjectIdOrHexString(id)) {
    return res.status(400).json({ error: 'Invalid problem ID', requestId });
  }
  if (typeof code !== 'string' || !code.trim() || Buffer.byteLength(code) > 100 * 1024) {
    return res.status(400).json({ error: 'Provide code up to 100 KB', requestId });
  }
  if (!isLanguageSupported(language)) {
    return res.status(400).json({ error: 'Unsupported language', requestId });
  }
  const normalizedLanguage = language.toLowerCase();
  const idempotencyKey = req.get('Idempotency-Key');
  if (idempotencyKey !== undefined && !/^[\w-]{1,128}$/.test(idempotencyKey)) {
    return res.status(400).json({ error: 'Invalid idempotency key', requestId });
  }
  const keyFilter = { userId: req.userId, idempotencyKey };
  const replay = async existing => {
    if (String(existing.problemId) !== id.toLowerCase() || existing.language !== normalizedLanguage || existing.code !== code) {
      return res.status(409).json({ error: 'Idempotency key already used for different source, language or problem', requestId });
    }
    return sendSubmission(res, await waitForResult(existing, res), requestId);
  };

  try {
    if (idempotencyKey) {
      const existing = await Submission.findOne(keyFilter).lean();
      if (existing) return await replay(existing);
    }
    const problem = await Problem.findById(id).lean();
    if (!problem) return res.status(404).json({ error: 'Problem not found', requestId });

    if (!legacyTestExecution()) {
      const testCases = problem.testCases ?? [];
      if (testCases.length > 128 || Buffer.byteLength(JSON.stringify(testCases)) > 1024 * 1024) {
        return res.status(503).json({ error: 'Problem test suite exceeds execution limits', requestId });
      }
      let job;
      try {
        job = await enqueue({
          jobKind: 'judge', userId: req.userId, problemId: id, problemName: problem.name || 'Unknown Problem',
          code, language: normalizedLanguage, testCases, idempotencyKey,
        });
      } catch (error) {
        if (error.code !== 11000 || !idempotencyKey) throw error;
        return await replay(await Submission.findOne(keyFilter).lean().orFail());
      }
      return sendSubmission(res, await waitForResult(job, res), requestId);
    }

    const { verdict, results } = await judgeSubmission({
      code,
      language: normalizedLanguage,
      testCases: problem.testCases,
    });
    const infrastructureFailure = verdict === verdicts.infrastructure;

    const submission = await Submission.create({
      userId: req.userId,
      problemId: id,
      problemName: problem.name || 'Unknown Problem',
      code,
      language: normalizedLanguage,
      verdict,
      status: infrastructureFailure ? 'error' : verdict === verdicts.accepted ? 'success' : 'failed',
    });

    logger.info('Submission recorded', { requestId, submissionId: submission.id, verdict });
    return res.status(infrastructureFailure ? 503 : 200).json({
      submissionId: submission.id,
      verdict,
      results,
      language: normalizedLanguage,
      requestId,
      ...(infrastructureFailure && { error: 'The judge could not complete this submission' }),
    });
  } catch (error) {
    logger.error('Submission could not be recorded', { requestId, problemId: id, errorType: error.name });
    return res.status(503).json({ error: 'Submission could not be recorded', requestId });
  }
});

router.get('/:id', authenticate, async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ error: 'Invalid submission ID' });
  }
  try {
    const submission = await Submission.findOne({ _id: req.params.id, userId: req.userId })
      .select('problemId problemName language verdict status submittedAt jobState')
      .lean();
    if (!submission) return res.status(404).json({ error: 'Submission not found' });
    return res.json(submission);
  } catch (error) {
    logger.error('Submission lookup failed', { requestId: req.id, errorType: error.name });
    return res.status(503).json({ error: 'Submission history is unavailable' });
  }
});

router.get('/:id/result', authenticate, rateLimiters.poll, async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.sendStatus(400);
  const job = await Submission.findOne({ _id: req.params.id, userId: req.userId })
    .select('jobState verdict result language').lean();
  if (!job) return res.sendStatus(404);
  res.set('Cache-Control', 'no-store');
  return sendSubmission(res, job, req.id);
});

export default router;
