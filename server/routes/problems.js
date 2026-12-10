import express from 'express';
import mongoose from 'mongoose';
import Problem from '../models/Problem.js';

const router = express.Router();
const problemFields = 'name statement difficulty topics';

router.get('/', async (req, res) => {
  try {
    res.json(await Problem.find().select(problemFields).lean());
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch problems' });
  }
});

router.get('/:id', async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ error: 'Invalid problem ID' });
  }
  try {
    const problem = await Problem.findById(req.params.id).select(`${problemFields} testCases`).lean();
    if (!problem) return res.status(404).json({ error: 'Problem not found' });

    const { testCases, ...details } = problem;
    const examples = (testCases ?? [])
      .filter(test => test?.isPublic === true)
      .map(({ input, output }) => ({ input, output }));
    return res.json({ ...details, examples });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch problem' });
  }
});

export default router;
