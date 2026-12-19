import { describe, expect, it, vi } from 'vitest';
import { ThumbnailService } from '../src/core/thumbnail-service.js';
import { silentLogger } from './support/fakes.js';
import { InMemoryFileSystem } from './support/in-memory-file-system.js';

type Generate = (video: string, thumbnail: string, signal: AbortSignal) => Promise<void>;

function setup(generateImplementation: Generate = () => Promise.resolve()) {
  const fileSystem = new InMemoryFileSystem();
  const generate = vi.fn(generateImplementation);
  const service = new ThumbnailService(
    { fileSystem, generator: { generate }, logger: silentLogger },
    { inputDir: '/in', outputDir: '/out', concurrency: 2 },
  );
  const run = (signal = new AbortController().signal) => service.run(signal);
  return { fileSystem, generate, run };
}

describe('ThumbnailService', () => {
  it('mirrors the input tree and keeps same-named videos apart', async () => {
    const { fileSystem, generate, run } = setup();
    fileSystem.addFile('/in/x/clip.mp4');
    fileSystem.addFile('/in/x/clip.mov');

    expect(await run()).toMatchObject({ generated: 2, skipped: 0, failed: 0 });
    expect(generate.mock.calls.map(([, thumbnail]) => thumbnail).sort()).toEqual([
      '/out/x/clip.mov.jpg',
      '/out/x/clip.mp4.jpg',
    ]);
  });

  it('skips up-to-date thumbnails and regenerates outdated ones', async () => {
    const { fileSystem, generate, run } = setup();
    fileSystem.addFile('/in/current.mp4', { modifiedAtMs: 100 });
    fileSystem.addFile('/out/current.mp4.jpg', { modifiedAtMs: 200 });
    fileSystem.addFile('/in/changed.mp4', { modifiedAtMs: 300 });
    fileSystem.addFile('/out/changed.mp4.jpg', { modifiedAtMs: 200 });

    expect(await run()).toMatchObject({ generated: 1, skipped: 1 });
    expect(generate.mock.calls.map(([video]) => video)).toEqual(['/in/changed.mp4']);
  });

  it('continues after a video fails', async () => {
    const { fileSystem, run } = setup((video) =>
      video.includes('bad') ? Promise.reject(new Error('corrupt')) : Promise.resolve(),
    );
    for (const name of ['a', 'bad', 'b', 'c']) fileSystem.addFile(`/in/${name}.mp4`);

    expect(await run()).toMatchObject({ generated: 3, failed: 1 });
  });

  it('counts unreadable subdirectories', async () => {
    const { fileSystem, run } = setup();
    fileSystem.addFile('/in/a.mp4');
    fileSystem.addFile('/in/secret/b.mp4');
    fileSystem.unreadableDirectories.add('/in/secret');

    expect(await run()).toMatchObject({ generated: 1, unreadableDirectories: 1 });
  });

  it('stops on abort without counting cancelled videos as failed', async () => {
    const controller = new AbortController();
    const { fileSystem, generate, run } = setup((_video, _thumbnail, signal) => {
      controller.abort();
      return Promise.reject(signal.reason as Error);
    });
    for (let i = 0; i < 10; i++) fileSystem.addFile(`/in/${i}.mp4`);

    expect(await run(controller.signal)).toMatchObject({ generated: 0, failed: 0 });
    expect(generate.mock.calls.length).toBeLessThanOrEqual(2);
  });
});
