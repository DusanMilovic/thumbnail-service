import type { IProcess } from '../ports/thumbnail-process.js';

export class ProcessTimeoutError extends Error {
  override name = 'ProcessTimeoutError';

  constructor(timeoutMs: number) {
    super(`Process did not finish within ${timeoutMs} ms`);
  }
}

export interface RunProcessOptions {
  timeoutMs: number;
  /** How long to wait for a killed process to exit before giving up on it. */
  killGraceMs: number;
  signal: AbortSignal;
}

/**
 * Waits for the process and returns its exit code. Kills it on timeout or abort.
 * Throws ProcessTimeoutError on timeout and the signal's reason on abort.
 */
export async function runProcess(
  process: IProcess,
  { timeoutMs, killGraceMs, signal }: RunProcessOptions,
): Promise<number> {
  const completion = process.waitForCompletion();
  const result = await waitFor(completion, timeoutMs, signal);
  if (result !== 'interrupted') return result;

  process.kill();
  // Normally this returns at once. The limit matters when the process is stuck in
  // uninterruptible I/O (e.g. a dead network mount), where even SIGKILL has no effect.
  await waitFor(
    completion.catch(() => undefined),
    killGraceMs,
  );

  signal.throwIfAborted();
  throw new ProcessTimeoutError(timeoutMs);
}

/** Waits for the promise, but no longer than the timeout or until the signal aborts. */
async function waitFor<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T | 'interrupted'> {
  let interrupt = (): void => {};
  const interrupted = new Promise<'interrupted'>((resolve) => {
    interrupt = () => resolve('interrupted');
  });

  const timer = setTimeout(interrupt, timeoutMs);
  signal?.addEventListener('abort', interrupt);
  if (signal?.aborted) interrupt();

  try {
    return await Promise.race([promise, interrupted]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', interrupt);
  }
}
