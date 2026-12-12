import { ExecutionError, withExecutionJob } from '../../backend/executors/index.js';

export const verdicts = {
  accepted: 'Accepted',
  wrong: 'Wrong Answer',
  compile: 'Compilation Error',
  runtime: 'Runtime Error',
  timeout: 'Time Limit Exceeded',
  infrastructure: 'Infrastructure Failure',
};

export async function judgeSubmission({ code, language, testCases }) {
  if (!testCases?.length || testCases.some(test =>
    typeof test?.input !== 'string' || typeof test.output !== 'string'
  )) {
    return { verdict: verdicts.infrastructure, results: [] };
  }

  const results = [];
  const publicCases = testCases.filter(test => test.isPublic === true);
  const privateCases = testCases.filter(test => test.isPublic !== true);
  try {
    const { result: verdict, ...timings } = await withExecutionJob(language, code, async run => {
      for (const test of [...publicCases, ...privateCases]) {
        const actual = (await run(test.input)).trim();
        const expected = test.output.trim();
        const passed = actual === expected;
        if (test.isPublic === true && results.length < 8) {
          results.push({ input: test.input, actual: actual.slice(0, 8192), expected, passed });
        }
        if (!passed) return verdicts.wrong;
      }
      return verdicts.accepted;
    });
    return { verdict, results, timings };
  } catch (error) {
    const verdict = error instanceof ExecutionError ? verdicts[error.kind] : verdicts.infrastructure;
    return { verdict, results };
  }
}
