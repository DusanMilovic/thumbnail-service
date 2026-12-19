import { describe, expect, it, vi } from 'vitest';
import { ThumbnailGenerator } from '../src/core/thumbnail-generator.js';
import { FakeProcess, silentLogger } from './support/fakes.js';
import { InMemoryFileSystem } from './support/in-memory-file-system.js';

const VIDEO = '/in/a.mp4';
const THUMBNAIL = '/out/a.mp4.jpg';

/** Each attempt uses the next process. Like ffmpeg, every one writes its output file. */
function setup(processes: FakeProcess[], { outputSize = 100, timeoutMs = 20 } = {}) {
  const fileSystem = new InMemoryFileSystem();
  const start = vi.fn((_videoPath: string, outputPath: string) => {
    const process = processes.shift();
    if (!process) throw new Error('Unexpected attempt');
    fileSystem.addFile(outputPath, { size: outputSize });
    return process;
  });
  const generator = new ThumbnailGenerator(
    { fileSystem, startThumbnailProcess: start, logger: silentLogger },
    { timeoutMs, killGraceMs: 20, maxAttempts: 3, retryDelayMs: 1 },
  );
  const generate = (signal = new AbortController().signal) =>
    generator.generate(VIDEO, THUMBNAIL, signal);
  return { fileSystem, start, generate };
}

describe('ThumbnailGenerator', () => {
  it('publishes the thumbnail under its final name only', async () => {
    const { fileSystem, start, generate } = setup([FakeProcess.exited(0)]);

    await generate();

    expect([...fileSystem.files.keys()]).toEqual([THUMBNAIL]);
    expect(start).toHaveBeenCalledExactlyOnceWith(VIDEO, expect.not.stringContaining(THUMBNAIL));
  });

  it('retries a failure that may be transient', async () => {
    const { fileSystem, start, generate } = setup([
      FakeProcess.exited(1, 'Input/output error'),
      FakeProcess.exited(0),
    ]);

    await generate();

    expect(start).toHaveBeenCalledTimes(2);
    expect([...fileSystem.files.keys()]).toEqual([THUMBNAIL]);
  });

  it('gives up after the maximum number of attempts, reporting stderr', async () => {
    const failure = () => FakeProcess.exited(1, 'Input/output error');
    const { fileSystem, start, generate } = setup([failure(), failure(), failure(), failure()]);

    await expect(generate()).rejects.toThrow('ffmpeg exited with code 1: Input/output error');
    expect(start).toHaveBeenCalledTimes(3);
    expect(fileSystem.files.size).toBe(0);
  });

  it('does not retry a corrupt video', async () => {
    const { start, generate } = setup([FakeProcess.exited(1, 'moov atom not found')]);

    await expect(generate()).rejects.toThrow('moov atom not found');
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('fails when ffmpeg succeeds without producing an image', async () => {
    const { fileSystem, generate } = setup([FakeProcess.exited(0)], { outputSize: 0 });

    await expect(generate()).rejects.toThrow('produced no image');
    expect(fileSystem.files.size).toBe(0);
  });

  it('kills a process that exceeds the timeout, without retrying', async () => {
    const process = new FakeProcess();
    const { fileSystem, start, generate } = setup([process]);

    await expect(generate()).rejects.toThrow('did not finish within 20 ms');
    expect(process.killed).toBe(true);
    expect(start).toHaveBeenCalledTimes(1);
    expect(fileSystem.files.size).toBe(0);
  });

  it('does not hang when a process survives being killed', async () => {
    const { generate } = setup([new FakeProcess('', true)]);

    await expect(generate()).rejects.toThrow('did not finish within 20 ms');
  });

  it('kills the process and cleans up when aborted', async () => {
    const process = new FakeProcess();
    const { fileSystem, start, generate } = setup([process], { timeoutMs: 60_000 });
    const controller = new AbortController();

    const result = expect(generate(controller.signal)).rejects.toThrow('stop');
    await vi.waitFor(() => expect(start).toHaveBeenCalled());
    controller.abort(new Error('stop'));
    await result;

    expect(process.killed).toBe(true);
    expect(fileSystem.files.size).toBe(0);
  });
});
