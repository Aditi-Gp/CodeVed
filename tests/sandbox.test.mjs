import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { withExecutionJob } from '../backend/executors/index.js';
import { verifySandbox } from '../backend/executors/dockerWorkspace.js';

const containers = () => execFileSync('docker', ['ps', '-aq', '--filter', 'label=org.codeved.sandbox=1'], { encoding: 'utf8' })
  .trim().split(/\s+/).filter(Boolean);
const runPython = (code, config) => withExecutionJob('python', code, run => run(''), config);

test('a disposable container enforces the configured boundary and is removed', async () => {
  await verifySandbox();
  const existing = containers();
  const code = [
    'import os, socket',
    'assert os.getuid() == 10001',
    'assert not os.path.exists("/var/run/docker.sock")',
    'assert "MONGO_URI" not in os.environ',
    'assert "JWT_SECRET" not in os.environ',
    'assert {name for _, name in socket.if_nameindex()} == {"lo"}',
    'assert not os.access("/root", os.R_OK)',
    'status = dict(line.split(":", 1) for line in open("/proc/self/status") if ":" in line)',
    'assert status["Seccomp"].strip() == "2"',
    'assert status["NoNewPrivs"].strip() == "1"',
    'open("/work/submission-marker", "w").close()',
    'print("isolated")',
  ].join('\n');
  const { result } = await withExecutionJob('python', code, async run => {
    const ids = containers().filter(id => !existing.includes(id));
    assert.equal(ids.length, 1);
    const [{ HostConfig, Config }] = JSON.parse(execFileSync('docker', ['inspect', ids[0]], { encoding: 'utf8' }));
    assert.equal(Config.User, '10001:10001');
    assert.equal(HostConfig.NetworkMode, 'none');
    assert.equal(HostConfig.ReadonlyRootfs, true);
    assert.equal(HostConfig.Privileged, false);
    assert.equal(HostConfig.PidMode, '');
    assert.equal(HostConfig.NanoCpus, 1_000_000_000);
    assert.equal(HostConfig.Memory, 384 * 1024 * 1024);
    assert.equal(HostConfig.MemorySwap, HostConfig.Memory);
    assert.equal(HostConfig.PidsLimit, 64);
    assert.deepEqual(HostConfig.CapDrop, ['ALL']);
    assert.ok(HostConfig.SecurityOpt.includes('no-new-privileges'));
    assert.ok(!HostConfig.Binds?.length);
    return run('');
  });
  assert.equal(result.trim(), 'isolated');
  assert.deepEqual(containers().sort(), existing.sort());
  const next = await runPython('import os\nassert not os.path.exists("/work/submission-marker")\nprint("clean")');
  assert.equal(next.result.trim(), 'clean');
});

test('time and output bounds terminate jobs and the next container starts cleanly', async () => {
  const existing = containers();
  await assert.rejects(runPython('while True: pass', { timeout: 1200 }), { kind: 'timeout' });
  await assert.rejects(runPython('print("X" * 8000)', { maxOutputSize: 4096 }), {
    kind: 'runtime', message: 'Output size limit exceeded',
  });
  await assert.rejects(runPython('bytearray(440 * 1024 * 1024)'), { kind: 'runtime' });
  assert.deepEqual(containers().sort(), existing.sort());
  assert.equal((await runPython('print("healthy")')).result.trim(), 'healthy');
});
