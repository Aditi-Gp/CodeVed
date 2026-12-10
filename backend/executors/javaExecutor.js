import path from 'node:path';
import { BaseExecutor } from './baseExecutor.js';

export class JavaExecutor extends BaseExecutor {
  async compile(filePath) {
    const cwd = path.dirname(filePath);
    await this.executeCommand('javac', ['-encoding', 'UTF-8', '-d', cwd, filePath], {
      cwd,
      compiling: true,
    });
    return filePath;
  }

  runOnly(filePath, input) {
    const className = path.basename(filePath, '.java');
    const heapMB = Math.floor(this.config.memoryLimit / (1024 * 1024));
    return this.run('java', [
      `-Xmx${heapMB}m`, '-XX:MaxMetaspaceSize=64m', '-cp', path.dirname(filePath), className,
    ], filePath, input);
  }
}
