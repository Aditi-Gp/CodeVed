import express from 'express';
import mongoose from 'mongoose';
import Problem from '../models/Problem.js';
import { logger } from '../../backend/utils/logger.js';

const router = express.Router();
const problemFields = 'name statement difficulty topics';

router.use((req, res, next) => {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ error: 'Problem catalogue unavailable', requestId: req.id });
  }
  next();
});

router.get('/', async (req, res) => {
  try {
    res.json(await Problem.find().select(problemFields).maxTimeMS(3500).lean());
  } catch (err) {
    logger.warn('Catalogue query failed', { requestId: req.id, errorType: err.name });
    res.status(503).json({ error: 'Problem catalogue unavailable', requestId: req.id });
  }
});

router.get('/:id', async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ error: 'Invalid problem ID' });
  }
  try {
    const problem = await Problem.findById(req.params.id).select(`${problemFields} testCases`).maxTimeMS(3500).lean();
    if (!problem) return res.status(404).json({ error: 'Problem not found' });

    const { testCases, ...details } = problem;
    const examples = (testCases ?? [])
      .filter(test => test?.isPublic === true)
      .map(({ input, output }) => ({ input, output }));
    return res.json({ ...details, examples });
  } catch (err) {
    logger.warn('Problem lookup failed', { requestId: req.id, errorType: err.name });
    return res.status(503).json({ error: 'Problem details unavailable', requestId: req.id });
  }
});

export default router;
