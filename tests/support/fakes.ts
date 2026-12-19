import type { Logger } from '../../src/ports/logger.js';
import type { IProcess } from '../../src/ports/thumbnail-process.js';

export const silentLogger: Logger = { info() {}, warn() {}, error() {} };

/** A process that runs until the test calls exit(), or until it is killed. */
export class FakeProcess implements IProcess {
  killed = false;
  exit!: (code: number) => void;
  private readonly completion = new Promise<number>((resolve) => {
    this.exit = resolve;
  });

  constructor(
    private readonly stderr = '',
    private readonly ignoresKill = false,
  ) {}

  static exited(code: number, stderr = ''): FakeProcess {
    const process = new FakeProcess(stderr);
    process.exit(code);
    return process;
  }

  kill(): void {
    this.killed = true;
    if (!this.ignoresKill) this.exit(-1);
  }

  waitForCompletion(): Promise<number> {
    return this.completion;
  }

  getStderr(): string {
    return this.stderr;
  }
}
