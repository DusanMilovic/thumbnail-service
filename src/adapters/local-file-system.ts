import type { Dirent } from 'node:fs';
import { mkdir, opendir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { DirectoryEntry, FileInfo, IFileSystem } from '../ports/file-system.js';

export class LocalFileSystem implements IFileSystem {
  async *listFiles(path: string): AsyncGenerator<DirectoryEntry> {
    for await (const entry of await opendir(path)) {
      yield { path: join(path, entry.name), type: entryType(entry) };
    }
  }

  async getFileInfo(path: string): Promise<FileInfo | undefined> {
    try {
      const { size, mtimeMs } = await stat(path);
      return { size, modifiedAtMs: mtimeMs };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }

  async createDirectory(path: string): Promise<void> {
    await mkdir(path, { recursive: true });
  }

  async rename(from: string, to: string): Promise<void> {
    await rename(from, to);
  }

  async removeFile(path: string): Promise<void> {
    await rm(path, { force: true });
  }
}

function entryType(entry: Dirent): DirectoryEntry['type'] {
  if (entry.isDirectory()) return 'directory';
  if (entry.isFile()) return 'file';
  return 'other';
}
