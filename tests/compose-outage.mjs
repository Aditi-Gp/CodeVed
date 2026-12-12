import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

assert.equal(process.env.COMPOSE_PROJECT_NAME, 'codeved-ci', 'Use the disposable CI Compose project');
const base = 'http://127.0.0.1:5000';
const docker = (...args) => execFileSync('docker', ['compose', ...args], { encoding: 'utf8', timeout: 30000 });

async function waitFor(route, status) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const response = await fetch(base + route, { signal: AbortSignal.timeout(2000) }).catch(() => null);
    if (response?.status === status) return response;
    await delay(250);
  }
  assert.fail(route + ' never returned ' + status);
}

const initial = await (await waitFor('/api/problems', 200)).json();
assert.ok(initial.length);
try {
  docker('stop', 'mongodb');
  await waitFor('/health', 503);
  const catalogueError = await (await waitFor('/api/problems', 503)).json();
  assert.ok(catalogueError.requestId);
} finally {
  docker('start', 'mongodb');
}
await waitFor('/health', 200);
const restored = await (await waitFor('/api/problems', 200)).json();
assert.deepEqual(restored.map(problem => problem._id).sort(), initial.map(problem => problem._id).sort());
console.log('Catalogue and API readiness recovered after a disposable MongoDB outage');
