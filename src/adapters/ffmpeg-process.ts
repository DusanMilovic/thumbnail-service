import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type { IProcess, StartThumbnailProcess } from '../ports/thumbnail-process.js';

const THUMBNAIL_WIDTH = 320;
const MAX_STDERR_LENGTH = 64 * 1024;

/** Throws if ffmpeg cannot be run, so a bad setup fails once and not once per video. */
export async function assertFfmpegAvailable(ffmpegPath: string): Promise<void> {
  try {
    await promisify(execFile)(ffmpegPath, ['-version']);
  } catch (error) {
    throw new Error(`Cannot run ffmpeg at "${ffmpegPath}"`, { cause: error });
  }
}

export function createFfmpegLauncher(ffmpegPath: string): StartThumbnailProcess {
  return (videoPath, outputPath) =>
    new ChildProcess(ffmpegPath, [
      '-nostdin',
      '-v', 'error',
      // A file named .mp4 can contain a playlist. Do not let it make network requests.
      '-protocol_whitelist', 'file',
      // The explicit protocol keeps ffmpeg from parsing names such as "a:b.mp4" as a URL.
      '-i', `file:${videoPath}`,
      // The thumbnail filter picks a representative frame, which avoids black intro frames.
      // It keeps 100 frames in memory to choose from, so they are scaled down first.
      '-vf', `scale=${THUMBNAIL_WIDTH}:-2,thumbnail`,
      '-frames:v', '1',
      '-update', '1',
      '-y', `file:${outputPath}`,
    ]);
}

class ChildProcess implements IProcess {
  private readonly child;
  private readonly completion: Promise<number>;
  private stderr = '';

  constructor(command: string, args: string[]) {
    this.child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    this.child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      this.stderr = (this.stderr + chunk).slice(-MAX_STDERR_LENGTH);
    });
    this.completion = new Promise((resolve, reject) => {
      this.child.once('error', reject);
      // The code is null when the process was ended by a signal.
      this.child.once('close', (code) => resolve(code ?? -1));
    });
  }

  kill(): void {
    // SIGKILL is safe because the output is a temporary file that gets discarded.
    this.child.kill('SIGKILL');
  }

  waitForCompletion(): Promise<number> {
    return this.completion;
  }

  getStderr(): string {
    return this.stderr;
  }
}
