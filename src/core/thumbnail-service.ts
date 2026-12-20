import { forEachConcurrent } from '../lib/for-each-concurrent.js';
import type { IFileSystem } from '../ports/file-system.js';
import type { Logger } from '../ports/logger.js';
import { scanVideos } from './scan-videos.js';
import type { ThumbnailGenerator } from './thumbnail-generator.js';
import { thumbnailPathFor } from './thumbnail-path.js';

export interface ServiceOptions {
  /** Absolute path of the directory to scan. */
  inputDir: string;
  /** Absolute path of the directory thumbnails are written to. */
  outputDir: string;
  /** Maximum number of videos processed at the same time. */
  concurrency: number;
}

export interface ServiceDependencies {
  fileSystem: IFileSystem;
  generator: Pick<ThumbnailGenerator, 'generate'>;
  logger: Logger;
}

export interface RunSummary {
  generated: number;
  /** Videos that already had an up-to-date thumbnail. */
  skipped: number;
  failed: number;
  unreadableDirectories: number;
}

/** Scans the input directory once and generates all missing or outdated thumbnails. */
export class ThumbnailService {
  constructor(
    private readonly deps: ServiceDependencies,
    private readonly options: ServiceOptions,
  ) {}

  /**
   * Problems with single videos or subdirectories are logged and counted, not thrown.
   * When the signal is aborted, running work is cancelled and the summary so far is returned.
   */
  async run(signal: AbortSignal): Promise<RunSummary> {
    const { fileSystem, logger } = this.deps;
    const { inputDir, outputDir, concurrency } = this.options;
    const summary: RunSummary = { generated: 0, skipped: 0, failed: 0, unreadableDirectories: 0 };

    const videoSource = scanVideos(fileSystem, inputDir, {
      excludedDirectory: outputDir,
      onDirectoryError: (path, error) => {
        summary.unreadableDirectories++;
        logger.error('Could not read directory', { path, error });
      },
      signal,
    });

    await forEachConcurrent(videoSource, concurrency, async (videoPath) => {
      if (signal.aborted) return;
      try {
        summary[await this.processVideo(videoPath, signal)]++;
      } catch (error) {
        if (signal.aborted) return;
        summary.failed++;
        logger.error('Could not generate thumbnail', { videoPath, error });
      }
    });

    return summary;
  }

  private async processVideo(
    videoPath: string,
    signal: AbortSignal,
  ): Promise<'generated' | 'skipped'> {
    const { inputDir, outputDir } = this.options;
    const thumbnailPath = thumbnailPathFor(videoPath, inputDir, outputDir);

    if (await this.isUpToDate(videoPath, thumbnailPath)) return 'skipped';

    await this.deps.generator.generate(videoPath, thumbnailPath, signal);
    this.deps.logger.info('Thumbnail generated', { videoPath, thumbnailPath });
    return 'generated';
  }

  private async isUpToDate(videoPath: string, thumbnailPath: string): Promise<boolean> {
    const thumbnail = await this.deps.fileSystem.getFileInfo(thumbnailPath);
    if (!thumbnail) return false;

    const video = await this.deps.fileSystem.getFileInfo(videoPath);
    return video !== undefined && thumbnail.modifiedAtMs >= video.modifiedAtMs;
  }
}
