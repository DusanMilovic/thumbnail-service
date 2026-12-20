# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A solution to a technical assessment: a program that scans a file system for video files and
generates a thumbnail for each of them with ffmpeg. The code is walked through in a live code
review, where small changes are also made on the spot. Prefer the smallest readable change, and
keep `README.md` true: its "Design decisions" and "Known limitations" describe actual behaviour.

## Commands

```sh
npm run check        # type check + lint + tests; run it before calling a change done
npm test             # all tests (Vitest)
npx vitest run tests/thumbnail-generator.test.ts               # one test file
npx vitest run tests/thumbnail-generator.test.ts -t "corrupt"  # one test, by name
npm run build        # compiles src/ to dist/
npm start -- --input <dir> --output <dir>                      # needs the build and ffmpeg
npm run demo         # builds, then runs on demo/videos into demo/thumbnails (git-ignored)
```

The tests use fakes and do not need ffmpeg. Running the program does: install it
(`brew install ffmpeg`) or set `FFMPEG_PATH`.

## Architecture

Ports and adapters:

- `src/ports/` holds interfaces only. `IProcess` and `StartThumbnailProcess` are exactly as given in
  the task. `IFileSystem` is an adapted version of the task's interface; the README lists the
  differences.
- `src/core/` is the logic. It imports ports and lib, never adapters.
- `src/lib/` has helpers that know nothing about thumbnails: the worker pool and the process
  timeout.
- `src/adapters/` has the real implementations (Node `fs`, ffmpeg through `spawn`, JSON logger).
  The task does not require them; they exist so that the program can be run locally.
- `src/cli.ts` is the only file that knows the concrete implementations. It wires everything
  together and maps the result to an exit code.
- `tests/support/` has the in-memory file system and the fake process that tests use in place of
  the adapters.

The path of one run:

```
cli.ts → ThumbnailService.run → forEachConcurrent → processVideo
       → ThumbnailGenerator.generate (retry loop) → attempt → runProcess → waitFor
```

Behaviour that spans several files:

- **Backpressure.** `scanVideos` is a lazy async generator. `forEachConcurrent` starts N workers
  that share its iterator, and each pulls the next video only when it is free, so nothing queues up
  in memory. Do not collect the scan into an array.
- **Cancellation.** One `AbortController` is created in `cli.ts`. Its signal is passed down through
  the service, the generator and `runProcess` to `waitFor`. New async steps should accept and
  honour that signal. A video cancelled this way is not counted as failed.
- **Errors are handled in three layers.** `generate` retries an attempt, except after a
  `PermanentThumbnailError` or a `ProcessTimeoutError`. The handler in `ThumbnailService.run`
  catches the final error of a video, counts and logs it, so the workers carry on. Only an error
  from the scanner itself (an unreadable input root) stops the run and reaches `cli.ts` as fatal.
- **Atomic publishing.** ffmpeg writes to `.tmp-<uuid>.jpg` next to the final path, and `rename`
  publishes it. Any failure removes the temporary file.
- **Up-to-date check.** No state is stored. A video is skipped when its thumbnail's modification
  time is not older than its own.
- **Output channels.** Logs are JSON lines on stderr. stdout carries only the run summary, or the
  usage text. Exit codes: `0` success, `1` some videos or directories failed, `2` the run could not
  start, `130` interrupted.

## Where common changes go

| Change | Place |
| --- | --- |
| New command-line option | `src/config.ts` (parsing and `USAGE`), passed on in `src/cli.ts`, plus the README table |
| Video extensions | `VIDEO_EXTENSIONS` in `src/core/scan-videos.ts` |
| Where thumbnails are stored, or their names | `src/core/thumbnail-path.ts` only |
| Retry rules and backoff | `isRetryable`, `PERMANENT_FFMPEG_ERRORS` and the loop in `src/core/thumbnail-generator.ts` |
| What the summary reports | `RunSummary` and the handler in `src/core/thumbnail-service.ts` |
| Thumbnail size, frame choice, ffmpeg flags | `src/adapters/ffmpeg-process.ts` |
| Another file system (remote, or the task's original interface) | a new class that implements `IFileSystem` in `src/adapters/`, swapped in `src/cli.ts` |

## Conventions

- ESM with `NodeNext`: relative imports end in `.js`, in tests as well.
- `noUncheckedIndexedAccess` is on, and ESLint runs the type-checked rules, so a floating promise
  is an error.
- There are no runtime dependencies, only Node built-ins.
- Timeouts in tests use real timers with small values (20 ms), not fake timers.
