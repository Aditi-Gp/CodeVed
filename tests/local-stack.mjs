import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from '../server/node_modules/mongoose/index.js';

const [script, ...args] = process.argv.slice(2);
assert.ok(script, 'Pass a JavaScript file or Node option followed by arguments');
const uri = new URL(process.env.CODEVED_TEST_MONGO_URI);
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(uri.hostname), 'Use disposable local MongoDB');
uri.pathname = '/codeved_stack_' + process.pid + '_' + Date.now();
const processes = [];
const apiPort = process.env.CODEVED_TEST_API_PORT || '5000';
const runPort = process.env.CODEVED_TEST_RUNNER_PORT || '8000';
const workerPort = Number(process.env.CODEVED_TEST_WORKER_PORT || 8097);
const workerCount = Number(process.env.CODEVED_TEST_WORKERS || 1);
assert.ok(Number.isSafeInteger(workerCount) && workerCount >= 1 && workerCount <= 4);
assert.ok(Number.isSafeInteger(workerPort) && workerPort > 0 && workerPort + workerCount <= 65536);
const workerPorts = Array.from({ length: workerCount }, (_, index) => workerPort + index);
const api = 'http://localhost:' + apiPort;
const runner = 'http://localhost:' + runPort;
const frontend = 'http://localhost:5173';
const env = {
  ...process.env, NODE_ENV: 'test', CODEVED_TRUSTED_LOCAL: '1', CODEVED_INLINE_TEST: '0',
  MONGO_URI: uri.href, JWT_SECRET: 'disposable-loopback-test-only', OPENAI_API_KEY: '',
  ALLOWED_ORIGINS: frontend, CODEVED_QUEUE_API: api, CODEVED_WORKER_HEALTH_PORT: workerPort,
  BIND_HOST: '127.0.0.1',
  CODEVED_API_URL: api, CODEVED_RUNNER_URL: runner, CODEVED_FRONTEND_URL: frontend,
  CODEVED_BENCH_METRICS_URL: workerPorts.map(port => 'http://127.0.0.1:' + port + '/metrics').join(','),
};

function start(args, moreEnv = {}, inherit = false) {
  const child = spawn(process.execPath, args, { env: { ...env, ...moreEnv }, stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'] });
  processes.push(child);
  if (!inherit) {
    child.stdout.on('data', chunk => { if (process.env.CODEVED_STACK_LOGS) process.stderr.write(chunk); });
    child.stderr.pipe(process.stderr);
  }
  return child;
}

async function ready(url, child) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline && child.exitCode === null) {
    const response = await fetch(url, { signal: AbortSignal.timeout(1000) }).catch(() => null);
    if (response?.ok) return;
    await delay(100);
  }
  throw new Error('Service unavailable at ' + url);
}

async function cleanup() {
  await Promise.all(processes.map(async child => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const done = once(child, 'exit');
    child.kill();
    await done;
  }));
}

for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, cleanup);

try {
  const seed = start(['server/seed.js'], {}, true);
  assert.equal((await once(seed, 'exit'))[0], 0, 'Seed disposable database');
  const server = start(['server/server.js'], { PORT: apiPort });
  const compiler = start(['backend/index.js'], { PORT: runPort });
  const services = [
    ready(api + '/health', server), ready(runner + '/', compiler),
  ];
  for (const port of workerPorts) {
    const worker = start(['server/worker.js'], { CODEVED_WORKER_HEALTH_PORT: String(port) });
    services.push(ready('http://127.0.0.1:' + port + '/', worker));
  }
  if (process.env.CODEVED_TEST_HEADLESS_STACK !== '1') {
    const web = start(['codeved-react/node_modules/vite/bin/vite.js', 'preview', 'codeved-react', '--host', 'localhost', '--port', '5173', '--strictPort']);
    services.push(ready(frontend, web));
  }
  await Promise.all(services);
  const check = start([script, ...args], {}, true);
  process.exitCode = (await once(check, 'exit'))[0] ?? 1;
} finally {
  await cleanup();
  await mongoose.connect(uri.href, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
