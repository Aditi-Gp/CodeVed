import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import mongoose from '../server/node_modules/mongoose/index.js';
import Problem from '../server/models/Problem.js';
import Submission from '../server/models/Submission.js';
import User from '../server/models/User.js';

const mongoUri = process.env.CODEVED_TEST_MONGO_URI;
assert.ok(mongoUri, 'Set CODEVED_TEST_MONGO_URI to a local MongoDB instance');
const dbName = `codeved_test_${process.pid}_${Date.now()}`;
const services = [];
const secretInput = '58 87';
const secretOutput = '145';
const validCode = 'a,b=map(int,input().split())\nprint(a+b)';
const privateWrongCode = 'a,b=map(int,input().split())\nprint(5 if a==2 else 0)';
let workspace, api, runner, token, refreshToken, userId, problemId;

async function startService(directory, script, env = {}) {
  const service = spawn(process.execPath, [script], {
    cwd: fileURLToPath(new URL(`../${directory}/`, import.meta.url)),
    env: {
      ...process.env,
      PORT: '0',
      NODE_ENV: 'test',
      CODEVED_INLINE_TEST: '1',
      CODEVED_TRUSTED_LOCAL: '1',
      EXECUTION_TIMEOUT: '1500',
      COMPILATION_TIMEOUT: '15000',
      MAX_OUTPUT_SIZE: '4096',
      OPENAI_API_KEY: '',
      TMP: workspace,
      TEMP: workspace,
      TMPDIR: workspace,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  services.push(service);
  return new Promise((resolve, reject) => {
    let diagnostics = '';
    const timer = setTimeout(() => reject(new Error(`Service startup timed out: ${diagnostics}`)), 15000);
    const onData = (chunk) => {
      diagnostics = (diagnostics + chunk).slice(-12000);
      const port = diagnostics.match(/Server started on port (\d+)/)?.[1];
      if (port) {
        clearTimeout(timer);
        resolve(`http://127.0.0.1:${port}`);
      }
    };
    service.stdout.on('data', onData);
    service.stderr.on('data', onData);
    service.once('error', error => {
      clearTimeout(timer);
      reject(error);
    });
    service.once('exit', (code, signal) => {
      clearTimeout(timer);
      reject(new Error(`Service stopped (${code ?? signal}): ${diagnostics}`));
    });
  });
}

async function request(base, route, { method = 'GET', body, auth } = {}) {
  const response = await fetch(base + route, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      ...(auth && { Authorization: `Bearer ${auth}` }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
    },
    signal: AbortSignal.timeout(30000),
  });
  return { status: response.status, body: await response.json() };
}

const submit = (code, language = 'python', id = problemId) => request(api, `/api/submit/${id}`, {
  method: 'POST', body: { code, language }, auth: token,
});
const run = (language, code) => request(runner, '/run', {
  method: 'POST', body: { code, language },
});
const assertClean = async () => assert.deepEqual(await readdir(workspace), []);

before(async () => {
  workspace = await mkdtemp(path.join(os.tmpdir(), 'codeved-regression-'));
  await mongoose.connect(mongoUri, { dbName, serverSelectionTimeoutMS: 5000 });
  await Promise.all([Problem.init(), Submission.init(), User.init()]);
  const mongoAddress = new URL(mongoUri);
  mongoAddress.pathname = `/${dbName}`;
  [api, runner] = await Promise.all([
    startService('server', 'server.js', { MONGO_URI: mongoAddress.href, JWT_SECRET: 'local-regression-secret' }),
    startService('backend', 'index.js'),
  ]);

  const problem = await Problem.create({
    name: 'Sum', difficulty: 'Easy', topics: ['Arrays'],
    testCases: [
      { input: '2 3', output: '5', isPublic: true },
      { input: secretInput, output: secretOutput },
    ],
  });
  problemId = problem.id;
  const credentials = { email: 'reviewer@example.test', password: 'test-password' };
  const registration = await request(api, '/api/auth/register', {
    method: 'POST', body: { username: 'reviewer', ...credentials },
  });
  assert.equal(registration.status, 200);
  const login = await request(api, '/api/auth/login', { method: 'POST', body: credentials });
  assert.equal(login.status, 200);
  ({ token, refreshToken, user: { id: userId } } = login.body);
  assert.ok(token);
});

after(async () => {
  await Promise.all(services.map(async service => {
    if (service.exitCode !== null || service.signalCode !== null || !service.pid) return;
    const exited = once(service, 'exit');
    service.kill();
    await exited;
  }));
  try {
    if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  } finally {
    await mongoose.disconnect();
    if (workspace) await rm(workspace, { recursive: true, force: true });
  }
});

test('starts without AI credentials, publishes only public examples, and requires submission auth', async () => {
  const list = await request(api, '/api/problems');
  const detail = await request(api, `/api/problems/${problemId}`);
  assert.equal(list.status, 200);
  assert.equal(detail.status, 200);
  assert.equal(Object.hasOwn(list.body[0], 'testCases'), false);
  assert.equal(Object.hasOwn(detail.body, 'testCases'), false);
  assert.deepEqual(detail.body.examples, [{ input: '2 3', output: '5' }]);
  const denied = await request(api, `/api/submit/${problemId}`, {
    method: 'POST', body: { code: validCode, language: 'python' },
  });
  assert.equal(denied.status, 401);
  const wrongTokenType = await request(api, '/api/auth/verify', { auth: refreshToken });
  assert.equal(wrongTokenType.status, 401);
  const refreshed = await request(api, '/api/auth/refresh', { method: 'POST', body: { refreshToken } });
  assert.equal(refreshed.status, 200);
  assert.equal((await request(api, '/api/auth/verify', { auth: refreshed.body.token })).status, 200);
  for (const service of [api, runner]) {
    const explanation = await request(service, '/api/explain', {
      method: 'POST', body: { code: validCode, language: 'python' },
    });
    assert.equal(explanation.status, 503);
    assert.match(explanation.body.error, /not configured/);
  }
});

test('records two concurrent accepted attempts as one unique solve and retrieves the verdict', async () => {
  const attempts = await Promise.all([submit(validCode, 'Python'), submit(validCode)]);
  for (const { status, body } of attempts) {
    assert.equal(status, 200);
    assert.equal(body.verdict, 'Accepted');
    assert.deepEqual(body.results, [{ input: '2 3', expected: '5', actual: '5', passed: true }]);
    const saved = await request(api, `/api/submit/${body.submissionId}`, { auth: token });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.verdict, 'Accepted');
    assert.equal(Object.hasOwn(saved.body, 'results'), false);
  }
  assert.notEqual(attempts[0].body.submissionId, attempts[1].body.submissionId);
  const profile = await request(api, `/api/auth/${userId}/progress`, { auth: token });
  const dashboard = await request(api, '/api/users/me/dashboard', { auth: token });
  assert.equal(profile.body.progress.totalAttempted, 2);
  assert.equal(profile.body.progress.totalSolved, 1);
  assert.equal(dashboard.body.data.analytics.totalSubmissions, 2);
  assert.equal(dashboard.body.data.analytics.problemsSolved, 1);
  assert.equal(dashboard.body.data.analytics.topicWise.Arrays, 1);
  await assertClean();
});

test('distinguishes wrong answers, compiler errors, runtime errors, and timeout', async () => {
  const cases = [
    [privateWrongCode, 'Wrong Answer'],
    ['def invalid syntax', 'Compilation Error'],
    ['raise SystemExit(1)', 'Runtime Error'],
    ['import time\ntime.sleep(5)', 'Time Limit Exceeded'],
  ];
  for (const [code, expected] of cases) {
    const { status, body } = await submit(code);
    assert.equal(status, 200);
    assert.equal(body.verdict, expected);
    assert.equal(body.results.length, expected === 'Wrong Answer' ? 1 : 0);
    assert.equal(JSON.stringify(body.results).includes(secretInput), false);
    assert.equal(JSON.stringify(body.results).includes(secretOutput), false);
    assert.equal(await Submission.countDocuments({ _id: body.submissionId, verdict: expected }), 1);
    await assertClean();
  }
  assert.equal((await submit(validCode)).body.verdict, 'Accepted');
  await assertClean();
});

test('rejects an empty suite even for a legacy document that bypassed schema validation', async () => {
  await assert.rejects(Problem.create({ name: 'Invalid', testCases: [] }), /at least one valid test case/);
  const { insertedId } = await Problem.collection.insertOne({ name: 'Legacy empty suite', testCases: [] });
  const { status, body } = await submit(validCode, 'python', insertedId);
  assert.equal(status, 503);
  assert.equal(body.verdict, 'Infrastructure Failure');
  assert.equal(await Submission.countDocuments({ _id: body.submissionId, status: 'error' }), 1);
});

test('never acknowledges a verdict when MongoDB rejects the submission write', async () => {
  const beforeCount = await Submission.countDocuments();
  const options = { collMod: Submission.collection.name };
  await mongoose.connection.db.command({
    ...options, validator: { verdict: { $ne: 'Accepted' } }, validationAction: 'error',
  });
  try {
    const { status, body } = await submit(validCode);
    assert.equal(status, 503);
    assert.match(body.error, /could not be recorded/);
    assert.equal(Object.hasOwn(body, 'verdict'), false);
    assert.equal(Object.hasOwn(body, 'submissionId'), false);
    assert.equal(await Submission.countDocuments(), beforeCount);
  } finally {
    await mongoose.connection.db.command({ ...options, validator: {} });
  }
  await assertClean();
});

test('/run cleans up after a C++ timeout and stdout/stderr caps and remains available', async () => {
  const timeout = await run('cpp', [
    '#include <thread>',
    '#include <chrono>',
    'int main() { std::this_thread::sleep_for(std::chrono::seconds(5)); }',
  ].join('\n'));
  assert.equal(timeout.status, 408);
  assert.equal(timeout.body.kind, 'timeout');
  await assertClean();

  const valid = await run('cpp', '#include <iostream>\nint main() { std::cout << "OK"; }');
  assert.equal(valid.status, 200);
  assert.equal(valid.body.output, 'OK');
  assert.ok(valid.body.timings.compilationMs > 0);
  assert.ok(valid.body.timings.runtimeMs > 0);
  for (const descriptor of ['stdout', 'stderr']) {
    const overLimit = await run('python', `import sys\nsys.${descriptor}.write("a"*5000)`);
    assert.equal(overLimit.status, 422);
    assert.equal(overLimit.body.kind, 'runtime');
    assert.match(overLimit.body.error, /Output size limit/);
    await assertClean();
  }

  const java = await run('java', 'public class Main { public static void main(String[] a) { System.out.println("OK"); } }');
  assert.equal(java.status, 200);
  assert.equal(java.body.output, 'OK');
  await assertClean();
});

test('classifies failure to spawn a tool as infrastructure failure', async () => {
  const { BaseExecutor } = await import('../backend/executors/baseExecutor.js');
  const executor = new BaseExecutor({ timeout: 1500, maxOutputSize: 4096 });
  await assert.rejects(
    executor.executeCommand(path.join(workspace, 'missing-tool'), [], { cwd: workspace }),
    { kind: 'infrastructure' },
  );
  await assertClean();
});
