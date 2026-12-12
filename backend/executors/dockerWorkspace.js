import { randomUUID } from 'node:crypto';
import { BaseExecutor, ExecutionError } from './baseExecutor.js';

const docker = 'docker';
const control = new BaseExecutor({ timeout: 10000, maxOutputSize: 16384 });
const cwd = process.cwd();
const executeDocker = (args, input) => control.executeCommand(docker, args, { cwd, input });

export async function verifySandbox() {
  const os = await executeDocker(['info', '--format', '{{.OSType}}']);
  if (os.trim() !== 'linux') throw new Error('Code execution requires a Linux Docker engine');
  await executeDocker(['image', 'inspect', '--format', '{{.Id}}', sandboxImage()]);
}

export function pruneStoppedSandboxes() {
  return executeDocker(['container', 'prune', '--force', '--filter', 'label=org.codeved.sandbox=1', '--filter', 'until=5m']);
}

function sandboxImage() {
  return process.env.CODEVED_SANDBOX_IMAGE || 'codeved-sandbox:local';
}

export async function withDockerWorkspace(filename, code, config, execute) {
  const name = `codeved-job-${randomUUID()}`;
  const start = performance.now();
  let cleanupFailed = false;
  const sandbox = new BaseExecutor({ ...config });
  const workspace = '/work';
  const source = `${workspace}/${filename}`;

  try {
    await executeDocker([
      'run', '--detach', '--rm', '--pull=never', '--name', name,
      '--label', 'org.codeved.sandbox=1', '--network=none', '--read-only',
      '--cap-drop=ALL', '--security-opt=no-new-privileges', '--user=10001:10001',
      '--cpus=1', '--memory=384m', '--memory-swap=384m', '--pids-limit=64',
      '--ulimit', 'core=0', '--log-driver=none',
      '--tmpfs', '/work:rw,exec,nosuid,nodev,size=48m,uid=10001,gid=10001,mode=0700',
      '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=16m,uid=10001,gid=10001,mode=0700',
      '--workdir', workspace, sandboxImage(), 'timeout', '--signal=KILL', '90s', 'sleep', 'infinity',
    ]);
    await executeDocker(['exec', '-i', name, 'sh', '-c', 'cat > "$1"', 'codeved', source], code);
  } catch {
    // The name is generated before creation so a partial startup can also be cleaned up.
    await executeDocker(['rm', '--force', name]).catch(() => {});
    throw new ExecutionError('infrastructure', 'Could not initialize execution container');
  }

  try {
    return await execute(source, (command, args, { input, compiling }) => {
      // Translate Windows separators when the worker runs on Docker Desktop.
      const linuxPath = value => value.startsWith('\\work') ? value.replaceAll('\\', '/') : value;
      return sandbox.executeCommand(docker, [
        'exec', '-i', '--env', 'TMPDIR=/tmp', name, linuxPath(command), ...args.map(linuxPath),
      ], { cwd, input, compiling });
    }, performance.now() - start);
  } finally {
    try {
      await executeDocker(['rm', '--force', name]);
    } catch (error) {
      cleanupFailed = !error.message.includes('No such container');
    }
    if (cleanupFailed) throw new ExecutionError('infrastructure', 'Could not remove execution container');
  }
}
