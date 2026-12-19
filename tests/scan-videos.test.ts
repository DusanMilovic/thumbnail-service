import { describe, expect, it, vi } from 'vitest';
import { isVideoFile, scanVideos, type ScanOptions } from '../src/core/scan-videos.js';
import { InMemoryFileSystem } from './support/in-memory-file-system.js';

function setup(...paths: string[]) {
  const fileSystem = new InMemoryFileSystem();
  for (const path of paths) fileSystem.addFile(path);
  const onDirectoryError = vi.fn();
  const scan = (options: Partial<ScanOptions> = {}) =>
    Array.fromAsync(
      scanVideos(fileSystem, '/in', {
        onDirectoryError,
        signal: new AbortController().signal,
        ...options,
      }),
    );
  return { fileSystem, onDirectoryError, scan };
}

describe('isVideoFile', () => {
  it.each(['a.mp4', 'A.MOV', '/x.y/b.tar.mkv'])('accepts %s', (path) => {
    expect(isVideoFile(path)).toBe(true);
  });

  it.each(['a.txt', 'mp4', '.mp4', 'a.mp4.jpg', 'index.ts'])('rejects %s', (path) => {
    expect(isVideoFile(path)).toBe(false);
  });
});

describe('scanVideos', () => {
  it('finds videos at any depth and ignores other files', async () => {
    const { scan } = setup('/in/a.mp4', '/in/notes.txt', '/in/x/b.mov', '/in/x/y/c.mkv');

    expect((await scan()).sort()).toEqual(['/in/a.mp4', '/in/x/b.mov', '/in/x/y/c.mkv']);
  });

  it('does not descend into the excluded directory', async () => {
    const { scan } = setup('/in/a.mp4', '/in/thumbs/b.mp4');

    expect(await scan({ excludedDirectory: '/in/thumbs' })).toEqual(['/in/a.mp4']);
  });

  it('reports an unreadable subdirectory and carries on', async () => {
    const { scan, fileSystem, onDirectoryError } = setup('/in/bad/a.mp4', '/in/good/b.mp4');
    fileSystem.unreadableDirectories.add('/in/bad');

    expect(await scan()).toEqual(['/in/good/b.mp4']);
    expect(onDirectoryError).toHaveBeenCalledExactlyOnceWith('/in/bad', expect.any(Error));
  });

  it('throws when the root is unreadable', async () => {
    const { scan, fileSystem } = setup('/in/a.mp4');
    fileSystem.unreadableDirectories.add('/in');

    await expect(scan()).rejects.toThrow('EACCES');
  });
});
