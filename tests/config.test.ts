import { describe, expect, it } from 'vitest';
import { isHelpRequested, parseConfig } from '../src/config.js';

const REQUIRED = ['--input', '/in', '--output', '/out'];

describe('isHelpRequested', () => {
  it('is true when --help or -h is among the arguments', () => {
    expect(isHelpRequested(['--help'])).toBe(true);
    expect(isHelpRequested(['-h'])).toBe(true);
    expect(isHelpRequested([...REQUIRED, '--help'])).toBe(true);
  });

  it('is false for a normal run', () => {
    expect(isHelpRequested(REQUIRED)).toBe(false);
  });
});

describe('parseConfig', () => {
  it('applies defaults', () => {
    expect(parseConfig(REQUIRED, {})).toEqual({
      inputDir: '/in',
      outputDir: '/out',
      concurrency: 4,
      timeoutMs: 120_000,
      maxAttempts: 3,
      ffmpegPath: 'ffmpeg',
    });
  });

  it('requires an input and an output directory', () => {
    expect(() => parseConfig(['--input', '/in'], {})).toThrow('required');
  });

  it.each(['0', '-1', '1.5', 'abc', ''])('rejects --concurrency=%s', (value) => {
    expect(() => parseConfig([...REQUIRED, `--concurrency=${value}`], {})).toThrow(
      'must be a positive integer',
    );
  });
});
