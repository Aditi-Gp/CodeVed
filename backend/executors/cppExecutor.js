import path from 'node:path';
import { BaseExecutor } from './baseExecutor.js';

export class CppExecutor extends BaseExecutor {
  async compile(filePath) {
    const cwd = path.dirname(filePath);
    const executable = path.join(cwd, 'program.exe');
    await this.executeCommand('g++', ['-std=c++17', '-O2', '-Wall', filePath, '-o', executable], {
      cwd,
      compiling: true,
    });
    return executable;
  }

  runOnly(executable, input) {
    return this.run(executable, [], executable, input);
  }
}
