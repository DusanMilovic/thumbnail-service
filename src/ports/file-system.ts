export interface DirectoryEntry {
  path: string;
  type: 'file' | 'directory' | 'other';
}

export interface FileInfo {
  size: number;
  modifiedAtMs: number;
}

/**
 * Adapted from the interface in the task:
 *  - everything is async, because the file system may be remote;
 *  - listing is streamed and includes the entry type, so huge directories are not
 *    buffered and scanning does not need a stat call per file;
 *  - the few write operations needed to publish a thumbnail are included.
 */
export interface IFileSystem {
  /** Streams the direct children of a directory. Symlinks are reported as 'other'. */
  listFiles(path: string): AsyncIterable<DirectoryEntry>;

  /** Resolves to undefined when the file does not exist. */
  getFileInfo(path: string): Promise<FileInfo | undefined>;

  /** Creates a directory and its parents. Succeeds if it already exists. */
  createDirectory(path: string): Promise<void>;

  /** Atomically moves a file, replacing the target if it exists. */
  rename(from: string, to: string): Promise<void>;

  /** Deletes a file. Succeeds if it does not exist. */
  removeFile(path: string): Promise<void>;
}
