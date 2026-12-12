import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

for (const [entry, message] of [
  ['server/server.js', /Render rollout requires a verified CodeVed worker/],
  ['backend/index.js', /Render rollout requires a configured CodeVed queue API/],
]) {
  test(entry + ' leaves the port closed on Render without queue configuration', () => {
    const child = spawnSync(process.execPath, [entry], {
      env: {
        ...process.env, RENDER: 'true', PORT: '0', CODEVED_RENDER_WORKER_CONFIGURED: '0',
        CODEVED_QUEUE_API: ' ', LOG_LEVEL: 'INFO',
      },
      encoding: 'utf8',
      timeout: 10000,
    });
    assert.equal(child.error, undefined);
    assert.equal(child.status, 1);
    const output = child.stdout + child.stderr;
    assert.match(output, message);
    assert.doesNotMatch(output, /Server started on port/);
  });
}
