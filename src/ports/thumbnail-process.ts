export interface IProcess {
  /** Terminates the process. */
  kill(): void;

  /** Resolves with the exit code; rejects if the process could not be started. */
  waitForCompletion(): Promise<number>;

  /** Returns the stderr output (available after completion). */
  getStderr(): string;
}

/** Starts an ffmpeg process that writes a thumbnail of the video to outputPath. */
export type StartThumbnailProcess = (videoPath: string, outputPath: string) => IProcess;
