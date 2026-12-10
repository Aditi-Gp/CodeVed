import path from 'node:path';
import { BaseExecutor } from './baseExecutor.js';

export class PythonExecutor extends BaseExecutor {
  async compile(filePath) {
    await this.executeCommand('python3', ['-m', 'py_compile', filePath], {
      cwd: path.dirname(filePath),
      compiling: true,
    });
    return filePath;
  }

  runOnly(filePath, input) {
    return this.run('python3', ['-u', filePath], filePath, input);
  }
}
