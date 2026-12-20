/**
 * Runs the handler for every item, with at most `concurrency` handlers in flight.
 *
 * Items are pulled from the source only when a worker is free, so a fast producer
 * cannot build up an unbounded backlog in memory.
 *
 * If the source or a handler throws, no new items are started, running handlers are
 * allowed to finish, and the first error is rethrown.
 */
export async function forEachConcurrent<T>(
  source: AsyncIterable<T>,
  concurrency: number,
  handler: (item: T) => Promise<void>,
): Promise<void> {
  const iterator = source[Symbol.asyncIterator]();
  const errors: unknown[] = [];

  const worker = async (): Promise<void> => {
    try {
      while (errors.length === 0) {
        const next = await iterator.next();
        if (next.done) return;
        await handler(next.value);
      }
    } catch (error) {
      errors.push(error);
    }
  };

  // Start "concurrency" workers. They share one iterator, so each video goes to exactly one of them
  await Promise.all(Array.from({ length: concurrency }, worker));

  if (errors.length > 0) {
    await iterator.return?.();
    throw errors[0];
  }
}
