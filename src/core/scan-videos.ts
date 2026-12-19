import { extname } from 'node:path';
import type { IFileSystem } from '../ports/file-system.js';

// .ts and .mts (MPEG transport streams) are left out on purpose: on most file systems
// they are far more likely to be TypeScript sources.
const VIDEO_EXTENSIONS: ReadonlySet<string> = new Set([
  '.3gp', '.avi', '.flv', '.m2ts', '.m4v', '.mkv', '.mov',
  '.mp4', '.mpeg', '.mpg', '.ogv', '.webm', '.wmv',
]);

export function isVideoFile(path: string): boolean {
  return VIDEO_EXTENSIONS.has(extname(path).toLowerCase());
}

export interface ScanOptions {
  /** Directory that is not descended into. */
  excludedDirectory?: string;
  /** Called when a subdirectory cannot be read. The scan then continues with the rest. */
  onDirectoryError: (path: string, error: unknown) => void;
  signal: AbortSignal;
}

/**
 * Lazily yields the paths of all videos under the root directory.
 * Throws if the root itself cannot be read, since that means nothing was scanned.
 */
export async function* scanVideos(
  fileSystem: IFileSystem,
  root: string,
  { excludedDirectory, onDirectoryError, signal }: ScanOptions,
): AsyncGenerator<string> {
  const pending = [root];

  for (let directory = pending.pop(); directory !== undefined; directory = pending.pop()) {
    try {
      for await (const entry of fileSystem.listFiles(directory)) {
        if (signal.aborted) return;

        if (entry.type === 'directory') {
          if (entry.path !== excludedDirectory) pending.push(entry.path);
        } else if (entry.type === 'file' && isVideoFile(entry.path)) {
          yield entry.path;
        }
      }
    } catch (error) {
      if (directory === root) throw error;
      onDirectoryError(directory, error);
    }
  }
}
