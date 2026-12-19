import { setImmediate as tick } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { forEachConcurrent } from '../src/lib/for-each-concurrent.js';

describe('forEachConcurrent', () => {
  it('handles every item once, reaching but never exceeding the limit', async () => {
    const handled: number[] = [];
    let running = 0;
    let peak = 0;

    await forEachConcurrent(numbers(20), 3, async (item) => {
      peak = Math.max(peak, ++running);
      await tick();
      running--;
      handled.push(item);
    });

    expect(handled.sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(peak).toBe(3);
  });

  it('pulls items only when a worker is free', async () => {
    let produced = 0;
    const release = Promise.withResolvers<void>();
    const run = forEachConcurrent(numbers(100, () => produced++), 2, () => release.promise);

    await tick();
    expect(produced).toBe(2);

    release.resolve();
    await run;
    expect(produced).toBe(100);
  });

  it('lets running handlers finish before rethrowing an error', async () => {
    let finished = false;

    const run = forEachConcurrent(numbers(10), 2, async (item) => {
      if (item === 0) throw new Error('boom');
      await tick();
      finished = true;
    });

    await expect(run).rejects.toThrow('boom');
    expect(finished).toBe(true);
  });
});

// eslint-disable-next-line @typescript-eslint/require-await
async function* numbers(count: number, onProduced = () => {}): AsyncGenerator<number> {
  for (let i = 0; i < count; i++) {
    onProduced();
    yield i;
  }
}
