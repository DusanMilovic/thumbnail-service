import { posix } from 'node:path';
import type { DirectoryEntry, FileInfo, IFileSystem } from '../../src/ports/file-system.js';

/** Directories exist implicitly, as the parents of files. */
export class InMemoryFileSystem implements IFileSystem {
  readonly files = new Map<string, FileInfo>();
  readonly unreadableDirectories = new Set<string>();

  addFile(path: string, { size = 1, modifiedAtMs = 0 }: Partial<FileInfo> = {}): void {
    this.files.set(path, { size, modifiedAtMs });
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async *listFiles(path: string): AsyncGenerator<DirectoryEntry> {
    if (this.unreadableDirectories.has(path)) throw new Error(`EACCES: ${path}`);

    const seen = new Set<string>();
    for (const filePath of [...this.files.keys()]) {
      if (!filePath.startsWith(`${path}/`)) continue;
      const [name = '', ...rest] = filePath.slice(path.length + 1).split('/');
      if (seen.has(name)) continue;
      seen.add(name);
      yield { path: posix.join(path, name), type: rest.length > 0 ? 'directory' : 'file' };
    }
  }

  getFileInfo(path: string): Promise<FileInfo | undefined> {
    return Promise.resolve(this.files.get(path));
  }

  createDirectory(): Promise<void> {
    return Promise.resolve();
  }

  rename(from: string, to: string): Promise<void> {
    const file = this.files.get(from);
    if (!file) return Promise.reject(new Error(`ENOENT: ${from}`));
    this.files.delete(from);
    this.files.set(to, file);
    return Promise.resolve();
  }

  removeFile(path: string): Promise<void> {
    this.files.delete(path);
    return Promise.resolve();
  }
}
