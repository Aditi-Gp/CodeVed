import { ExecutionError, withExecutionJob } from '../../backend/executors/index.js';

export const runStatuses = { compile: 400, runtime: 422, timeout: 408, infrastructure: 503 };

export async function executeRun(language, code, input) {
  const start = performance.now();
  try {
    const { result, ...timings } = await withExecutionJob(language, code, run => run(input));
    return { success: true, output: result.trim(), timings, executionTime: Math.round(performance.now() - start) };
  } catch (error) {
    const kind = error instanceof ExecutionError ? error.kind : 'infrastructure';
    return {
      success: false, kind,
      error: kind === 'infrastructure' ? 'Execution service failed'
        : error.message.replace(/[^\s"'()]*[\\/]codeved-[^\s"'()]+/g, '[workspace]'),
      executionTime: Math.round(performance.now() - start),
    };
  }
}
