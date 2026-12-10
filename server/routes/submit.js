import express from 'express';
import mongoose from 'mongoose';
import Problem from '../models/Problem.js';
import Submission from '../models/Submission.js';
import { isLanguageSupported } from '../../backend/executors/index.js';
import { logger } from '../../backend/utils/logger.js';
import { authenticate } from '../middleware/auth.js';
import { judgeSubmission, verdicts } from '../services/judgeSubmission.js';

const router = express.Router();

router.post('/:id', authenticate, async (req, res) => {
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

  try {
    const problem = await Problem.findById(id).lean();
    if (!problem) return res.status(404).json({ error: 'Problem not found', requestId });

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
      .select('problemId problemName language verdict status submittedAt')
      .lean();
    if (!submission) return res.status(404).json({ error: 'Submission not found' });
    return res.json(submission);
  } catch (error) {
    logger.error('Submission lookup failed', { requestId: req.id, errorType: error.name });
    return res.status(503).json({ error: 'Submission history is unavailable' });
  }
});

export default router;
