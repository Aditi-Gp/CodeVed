import { spawn } from 'node:child_process';
import path from 'node:path';

export class ExecutionError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

export class BaseExecutor {
  constructor(config = {}) {
    this.config = config;
  }

  async executeCommand(command, args, { cwd, input, compiling = false }) {
    if (this.config.transport) {
      return this.config.transport(command, args, { cwd, input, compiling });
    }
    const timeout = compiling ? this.config.compilationTimeout : this.config.timeout;
    const failureKind = compiling ? 'compile' : 'runtime';
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) =>
        ['PATH', 'SYSTEMROOT', 'WINDIR'].includes(key.toUpperCase())
      )
    );
    Object.assign(env, { TMP: cwd, TEMP: cwd, TMPDIR: cwd });

    return new Promise((resolve, reject) => {
      const useProcessGroup = process.platform !== 'win32';
      const child = spawn(command, args, {
        cwd,
        env,
        detached: useProcessGroup,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      const stdout = [];
      const stderr = [];
      let bytes = 0;
      let failure;

      const kill = () => {
        if (!child.pid) return;
        try {
          if (useProcessGroup) process.kill(-child.pid, 'SIGKILL');
          else child.kill('SIGKILL');
        } catch (error) {
          if (error.code !== 'ESRCH') {
            failure ??= new ExecutionError('infrastructure', 'Could not terminate the process');
          }
        }
      };

      const abort = (error) => {
        if (failure) return;
        failure = error;
        clearTimeout(timer);
        kill();
        child.stdin.destroy();
        child.stdout.destroy();
        child.stderr.destroy();
      };

      const timer = setTimeout(() => {
        abort(new ExecutionError('timeout', `Process exceeded its ${timeout} ms time limit`));
      }, timeout);

      const capture = (chunks) => (chunk) => {
        if (failure) return;
        bytes += chunk.length;
        if (bytes > this.config.maxOutputSize) {
          abort(new ExecutionError(failureKind, 'Output size limit exceeded'));
          return;
        }
        chunks.push(chunk);
      };

      child.stdout.on('data', capture(stdout));
      child.stderr.on('data', capture(stderr));
      child.stdin.on('error', (error) => {
        // Programs can exit or close stdin before consuming all input.
        if (!['EPIPE', 'ECONNRESET', 'ERR_STREAM_DESTROYED'].includes(error.code)) {
          abort(new ExecutionError('infrastructure', 'Failed to send program input'));
        }
      });
      child.on('error', (error) => {
        abort(new ExecutionError('infrastructure', `Process start failed: ${error.code || error.message}`));
      });
      child.once('exit', () => {
        if (useProcessGroup && !failure) kill();
      });
      child.once('close', (code, signal) => {
        clearTimeout(timer);
        if (failure) return reject(failure);
        if (code !== 0 || signal) {
          const diagnostics = Buffer.concat(stderr).toString('utf8').trim();
          return reject(new ExecutionError(
            failureKind,
            diagnostics || `Process exited with ${signal || code}`,
          ));
        }
        resolve(Buffer.concat(stdout).toString('utf8'));
      });

      child.stdin.end(input);
    });
  }

  async compile(filePath) {
    return filePath;
  }

  run(command, args, filePath, input) {
    return this.executeCommand(command, args, { cwd: path.dirname(filePath), input });
  }
}
