import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

export interface Config {
  inputDir: string;
  outputDir: string;
  concurrency: number;
  timeoutMs: number;
  maxAttempts: number;
  ffmpegPath: string;
}

export const USAGE = `Usage: npm start -- --input <dir> --output <dir> [options]

  --concurrency <n>      videos processed at the same time (default: 4)
  --timeout-seconds <n>  time limit for a single ffmpeg process (default: 120)
  --max-attempts <n>     attempts per video (default: 3)
  -h, --help             show this text

Environment:
  FFMPEG_PATH            ffmpeg binary to use (default: ffmpeg)`;

export function isHelpRequested(args: string[]): boolean {
  return args.includes('--help') || args.includes('-h');
}

/** Throws an error with a readable message if the arguments are not valid. */
export function parseConfig(args: string[], env: NodeJS.ProcessEnv): Config {
  const { values } = parseArgs({
    args,
    options: {
      input: { type: 'string' },
      output: { type: 'string' },
      concurrency: { type: 'string', default: '4' },
      'timeout-seconds': { type: 'string', default: '120' },
      'max-attempts': { type: 'string', default: '3' },
    },
  });
  if (!values.input || !values.output) throw new Error('--input and --output are required');

  return {
    inputDir: resolve(values.input),
    outputDir: resolve(values.output),
    concurrency: positiveInteger('--concurrency', values.concurrency),
    timeoutMs: positiveInteger('--timeout-seconds', values['timeout-seconds']) * 1_000,
    maxAttempts: positiveInteger('--max-attempts', values['max-attempts']),
    ffmpegPath: env.FFMPEG_PATH || 'ffmpeg',
  };
}

function positiveInteger(name: string, value: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error(`${name} must be a positive integer, got "${value}"`);
  }
  return number;
}
