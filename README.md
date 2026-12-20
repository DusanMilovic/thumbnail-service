# Thumbnail generation service

Scans a directory tree for video files and generates a thumbnail for each of them with ffmpeg.
A run processes the whole tree once and exits, so it can be started by cron or any other scheduler.
Videos that already have an up-to-date thumbnail are skipped.

## Usage

Requires Node.js 22+ and ffmpeg.

```sh
npm install
npm run build
npm start -- --input ./videos --output ./thumbnails
```

| Option | Default | |
| --- | --- | --- |
| `--concurrency` | 4 | Videos processed at the same time |
| `--timeout-seconds` | 120 | Time limit for a single ffmpeg process |
| `--max-attempts` | 3 | Attempts per video |
| `-h`, `--help` | | Prints the usage |

Set `FFMPEG_PATH` if ffmpeg is not on the `PATH`.

Logs are written to stderr as JSON lines, and a summary of the run to stdout.
Exit codes: `0` success, `1` some videos or directories failed, `2` the run could not start or the
input directory could not be read, `130` interrupted.

`npm run check` runs the type check, the linter and the tests. The tests use an in-memory file
system and fake processes, so they do not need ffmpeg.

## Demo

`npm run demo` builds the program and runs it on `demo/videos`, writing to `demo/thumbnails`:

```
demo/videos/
  clip.mp4               generated
  clip.mov               generated, does not collide with clip.mp4
  notes.txt              ignored, not a video
  trips/broken.mkv       fails: not a real video, so it is not retried
  trips/2024/BEACH.MP4   generated, extensions are case-insensitive
```

The first run generates three thumbnails and exits with code `1` because of `broken.mkv`. A second
run skips the three that are up to date. Touch a video (`touch demo/videos/clip.mp4`) to see its
thumbnail regenerated, or delete `demo/thumbnails` to start over.

## Structure

```
src/
  ports/      Interfaces to the outside world: file system, ffmpeg process, logger
  core/       The logic, which depends only on the ports and lib
    scan-videos.ts          walks the tree and yields video paths
    thumbnail-generator.ts  one video: timeout, retries, atomic publishing
    thumbnail-path.ts       where the thumbnail of a video is stored
    thumbnail-service.ts    one run: scan, skip what is up to date, generate the rest
  lib/        Generic helpers: bounded concurrency, process timeout
  adapters/   Local implementations of the ports
  config.ts   Command-line arguments and their defaults
  cli.ts      Wires everything together
```

The task says implementations of the file system and process interfaces can be assumed. The ones in
`adapters/` are small and exist so that the program can be run locally.

## Design decisions

**File system interface.** The task allows changing the suggested interface, as long as it can be
implemented on a POSIX file system. I changed it in these ways:

- Every method is async, because the file system may be remote.
- `listFiles` is a stream that includes the type of each entry. Large directories are not held in
  memory, and the scan needs no extra call per file to learn whether it is a directory.
- `openFile` is called `getFileInfo`, because it reads metadata and does not open the file. It
  returns only what the program uses: the size and the modification time. `isDirectory` moved to
  the listing, and `name` and `permissions` are not needed.
- `createDirectory`, `rename` and `removeFile` are added, because storing thumbnails needs them.

Each method maps directly to a POSIX operation: `readdir`, `stat`, `mkdir`, `rename` and `unlink`.

**Concurrency.** A fixed number of workers pull videos from the scanner. The scanner only advances
when a worker is free, so memory use does not grow with the number of videos.

**Where thumbnails are stored.** The output directory mirrors the input tree:
`videos/a/clip.mp4` becomes `thumbnails/a/clip.mp4.jpg`. Keeping the original extension prevents
`clip.mp4` and `clip.mov` from overwriting each other. The input directory is never written to,
unless the output directory is placed inside it.

**Atomic publishing.** ffmpeg writes to a temporary file, which is renamed when it is complete.
Readers never see a partial image, and a crash cannot leave one that later runs would skip.

**State.** There is no database. A thumbnail is up to date if it is at least as new as its video,
so an interrupted run continues where it stopped.

**Failures.** One bad video or unreadable subdirectory does not stop the run.

- Failed attempts are retried with exponential backoff, unless stderr shows that a retry is
  pointless, such as for a corrupt file.
- Timeouts are not retried within a run, because the video has already blocked a worker for the
  whole time limit.
- An exit code of 0 is not trusted on its own. ffmpeg can succeed without writing an image, so the
  output is checked as well.

**Shutdown.** On SIGINT or SIGTERM, running ffmpeg processes are killed and their temporary files
removed. A second signal ends the program immediately, without this cleanup.

## Known limitations

- Videos are recognised by extension. `.ts` is left out because it usually means TypeScript.
- Symlinks are not followed, which also rules out cycles.
- A video replaced by one with an *older* modification time is not noticed.
- A video with a modification time in the future, for example from a camera with a wrong clock,
  gets its thumbnail regenerated on every run until that time has passed. Storing the size and
  modification time of the source would solve both of these.
- Permanently broken videos are tried again on every run.
- Thumbnails of deleted videos are not removed.
- If the program itself is killed with SIGKILL or by a second signal, `.tmp-*.jpg` files can be
  left in the output directory.
- If an ffmpeg process cannot be killed, for example when it hangs on a dead network mount, the
  run still finishes and prints its summary, but the program does not exit until that process is
  gone.

## Scaling further

One process is limited by the CPU and bandwidth of one machine. The next step would be to put a
queue (such as SQS or BullMQ) between the two halves: the scanner publishes video paths, and
workers on many machines consume them and call `ThumbnailGenerator`. The generator needs no changes
for this, as it handles one video at a time, and processing the same video twice is harmless.

For production I would also add metrics (duration, failure rate, queue depth), a record of
permanently failing videos, and an integration test with a real ffmpeg in CI.
