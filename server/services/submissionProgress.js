import mongoose from 'mongoose';
import Problem from '../models/Problem.js';
import Submission from '../models/Submission.js';

export async function getSubmissionProgress(userId, previousProgress) {
  const byProblem = await Submission.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId), verdict: { $exists: true } } },
    {
      $group: {
        _id: '$problemId',
        attempts: { $sum: 1 },
        judged: { $sum: { $cond: [{ $eq: ['$status', 'error'] }, 0, 1] } },
        accepted: { $sum: { $cond: [{ $eq: ['$verdict', 'Accepted'] }, 1, 0] } },
      },
    },
  ]);

  const solvedIds = byProblem.filter(problem => problem.accepted > 0).map(problem => problem._id);
  const solvedProblems = await Problem.find({ _id: { $in: solvedIds } }).select('difficulty topics').lean();
  const topicWise = { Arrays: 0, Strings: 0, DP: 0, Greedy: 0, Graphs: 0, BinarySearch: 0 };
  const difficultyWise = { Easy: 0, Medium: 0, Hard: 0 };
  for (const problem of solvedProblems) {
    for (const topic of new Set(problem.topics)) {
      if (Object.hasOwn(topicWise, topic)) topicWise[topic]++;
    }
    if (Object.hasOwn(difficultyWise, problem.difficulty)) difficultyWise[problem.difficulty]++;
  }

  const totalAttempted = byProblem.reduce((sum, problem) => sum + problem.attempts, 0);
  const judged = byProblem.reduce((sum, problem) => sum + problem.judged, 0);
  const accepted = byProblem.reduce((sum, problem) => sum + problem.accepted, 0);

  return {
    progress: {
      totalAttempted,
      totalSolved: solvedIds.length,
      streak: previousProgress?.streak ?? 0,
      lastSolvedDate: previousProgress?.lastSolvedDate,
      topicWise,
      difficultyWise,
    },
    accuracy: judged ? Number((accepted / judged * 100).toFixed(2)) : 0,
  };
}
