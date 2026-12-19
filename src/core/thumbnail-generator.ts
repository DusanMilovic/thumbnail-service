import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { ProcessTimeoutError, runProcess } from '../lib/run-process.js';
import type { IFileSystem } from '../ports/file-system.js';
import type { Logger } from '../ports/logger.js';
import type { StartThumbnailProcess } from '../ports/thumbnail-process.js';

export interface GeneratorOptions {
  timeoutMs: number;
  killGraceMs: number;
  maxAttempts: number;
  /** Delay before the second attempt. Doubles with every further attempt. */
  retryDelayMs: number;
}

export interface GeneratorDependencies {
  fileSystem: IFileSystem;
  startThumbnailProcess: StartThumbnailProcess;
  logger: Logger;
}

/** A failure that would most likely repeat if the same video was tried again right away. */
export class PermanentThumbnailError extends Error {
  override name = 'PermanentThumbnailError';
}

// ffmpeg's exit code does not say why it failed, so stderr is the only hint available.
// Anything not recognised here is retried.
const PERMANENT_FFMPEG_ERRORS = [
  /invalid data found when processing input/i,
  /moov atom not found/i,
  /does not contain any stream/i,
  /matches no streams/i,
  /permission denied/i,
];

const MAX_STDERR_IN_MESSAGE = 2_000;

/** Generates the thumbnail of a single video. */
export class ThumbnailGenerator {
  constructor(
    private readonly deps: GeneratorDependencies,
    private readonly options: GeneratorOptions,
  ) {}

  /** Throws if the thumbnail could not be generated, or if the signal is aborted. */
  async generate(videoPath: string, thumbnailPath: string, signal: AbortSignal): Promise<void> {
    const { maxAttempts, retryDelayMs } = this.options;

    for (let attempt = 1; ; attempt++) {
      signal.throwIfAborted();
      try {
        return await this.attempt(videoPath, thumbnailPath, signal);
      } catch (error) {
        if (signal.aborted || attempt >= maxAttempts || !isRetryable(error)) throw error;

        const delayMs = retryDelayMs * 2 ** (attempt - 1);
        this.deps.logger.warn('Thumbnail attempt failed, retrying', {
          videoPath, attempt, delayMs, error,
        });
        await sleep(delayMs, undefined, { signal });
      }
    }
  }

  private async attempt(
    videoPath: string,
    thumbnailPath: string,
    signal: AbortSignal,
  ): Promise<void> {
    const { fileSystem, startThumbnailProcess } = this.deps;
    const directory = dirname(thumbnailPath);
    // ffmpeg writes to a temporary file that is renamed once complete, so a partial image is
    // never visible under the final name. It is in the same directory because a rename is only
    // atomic within one file system. The unique name keeps concurrent runs apart.
    const temporaryPath = join(directory, `.tmp-${randomUUID()}.jpg`);

    await fileSystem.createDirectory(directory);
    try {
      const process = startThumbnailProcess(videoPath, temporaryPath);
      const exitCode = await runProcess(process, { ...this.options, signal });
      // Ctrl+C reaches ffmpeg as well, so it may have exited before we got to kill it.
      signal.throwIfAborted();

      if (exitCode !== 0) throw ffmpegError(exitCode, process.getStderr());

      // ffmpeg can exit with 0 without writing a frame, e.g. for a video with no frames.
      const output = await fileSystem.getFileInfo(temporaryPath);
      if (!output || output.size === 0) {
        throw new PermanentThumbnailError('ffmpeg succeeded but produced no image');
      }

      await fileSystem.rename(temporaryPath, thumbnailPath);
    } catch (error) {
      await this.removeTemporaryFile(temporaryPath);
      throw error;
    }
  }

  private async removeTemporaryFile(path: string): Promise<void> {
    try {
      await this.deps.fileSystem.removeFile(path);
    } catch (error) {
      // Must not hide the error that caused the cleanup.
      this.deps.logger.warn('Could not remove temporary file', { path, error });
    }
  }
}

function isRetryable(error: unknown): boolean {
  // A timed out video has already held a worker for the full timeout and would most likely
  // do so again. The next run picks it up instead.
  return !(error instanceof PermanentThumbnailError || error instanceof ProcessTimeoutError);
}

function ffmpegError(exitCode: number, stderr: string): Error {
  const message = `ffmpeg exited with code ${exitCode}: ${stderr.trim().slice(-MAX_STDERR_IN_MESSAGE)}`;
  const isPermanent = PERMANENT_FFMPEG_ERRORS.some((pattern) => pattern.test(stderr));
  return isPermanent ? new PermanentThumbnailError(message) : new Error(message);
}
