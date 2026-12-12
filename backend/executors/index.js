import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { withDockerWorkspace } from './dockerWorkspace.js';
import { ExecutionError } from './baseExecutor.js';
import { CppExecutor } from './cppExecutor.js';
import { JavaExecutor } from './javaExecutor.js';
import { PythonExecutor } from './pythonExecutor.js';

const executors = new Map([
  ['cpp', CppExecutor],
  ['java', JavaExecutor],
  ['python', PythonExecutor],
]);

const positiveInteger = (value, fallback) => {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
};

export function getSupportedLanguages() {
  return [...executors.keys()];
}

export function isLanguageSupported(language) {
  return typeof language === 'string' && executors.has(language.toLowerCase());
}

export async function withExecutionJob(language, code, run, overrides = {}) {
  language = language.toLowerCase();
  const Executor = executors.get(language);
  const config = {
    timeout: positiveInteger(process.env.EXECUTION_TIMEOUT, 10000),
    compilationTimeout: positiveInteger(process.env.COMPILATION_TIMEOUT, 10000),
    maxOutputSize: positiveInteger(process.env.MAX_OUTPUT_SIZE, 1024 * 1024),
    memoryLimit: positiveInteger(process.env.MEMORY_LIMIT, 256 * 1024 * 1024),
    ...overrides,
  };

  let filename = language === 'cpp' ? 'main.cpp' : 'main.py';
  if (language === 'java') {
    const className = code.match(/\bpublic\s+(?:(?:final|abstract)\s+)?class\s+([\w$]+)/)?.[1];
    if (!className) throw new ExecutionError('compile', 'Java code must declare a public class');
    filename = `${className}.java`;
  }

  const execute = async (source, transport, startupMs = 0) => {
    const executor = new Executor({ ...config, transport });
    const compileStart = performance.now();
    const executable = await executor.compile(source);
    const runtimeStart = performance.now();
    const result = await run((input) => executor.runOnly(executable, input));
    return {
      result,
      startupMs,
      compilationMs: runtimeStart - compileStart,
      runtimeMs: performance.now() - runtimeStart,
    };
  };

  if (process.env.NODE_ENV !== 'test' || process.env.CODEVED_TRUSTED_LOCAL !== '1') {
    return withDockerWorkspace(filename, code, config, execute);
  }

  const workspace = await mkdtemp(path.join(os.tmpdir(), 'codeved-'));
  try {
    const source = path.join(workspace, filename);
    await writeFile(source, code, 'utf8');
    return await execute(source);
  } finally {
    await rm(workspace, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
}

export { ExecutionError };
