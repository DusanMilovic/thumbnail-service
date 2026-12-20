import { assertFfmpegAvailable, createFfmpegLauncher } from './adapters/ffmpeg-process.js';
import { JsonLogger } from './adapters/json-logger.js';
import { LocalFileSystem } from './adapters/local-file-system.js';
import { type Config, isHelpRequested, parseConfig, USAGE } from './config.js';
import { ThumbnailGenerator } from './core/thumbnail-generator.js';
import { ThumbnailService } from './core/thumbnail-service.js';

const EXIT_OK = 0;
const EXIT_SOME_FAILED = 1;
const EXIT_FATAL = 2;
const EXIT_INTERRUPTED = 130;

/** Returns the exit code. */
async function main(args: string[]): Promise<number> {
  if (isHelpRequested(args)) {
    console.log(USAGE);
    return EXIT_OK;
  }
  const config = readConfig(args);
  if (!config) return EXIT_FATAL;

  // Check if ffmpeg is installed and we have right path
  await assertFfmpegAvailable(config.ffmpegPath);

  // The first signal shuts down gracefully, a second one ends the program immediately.
  const shutdown = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => shutdown.abort());
  }

  const logger = new JsonLogger();
  const fileSystem = new LocalFileSystem();
  const generator = new ThumbnailGenerator(
    { fileSystem, startThumbnailProcess: createFfmpegLauncher(config.ffmpegPath), logger },
    {
      timeoutMs: config.timeoutMs,
      maxAttempts: config.maxAttempts,
      killGraceMs: 5_000,
      retryDelayMs: 500,
    },
  );
  const service = new ThumbnailService({ fileSystem, generator, logger }, config);

  const summary = await service.run(shutdown.signal);
  console.log(JSON.stringify(summary));

  if (shutdown.signal.aborted) return EXIT_INTERRUPTED;
  return summary.failed + summary.unreadableDirectories > 0 ? EXIT_SOME_FAILED : EXIT_OK;
}

function readConfig(args: string[]): Config | undefined {
  try {
    return parseConfig(args, process.env);
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${USAGE}`);
    return undefined;
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(`Fatal: ${(error as Error).message}`);
  process.exitCode = EXIT_FATAL;
}
