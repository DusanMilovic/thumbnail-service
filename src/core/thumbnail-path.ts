import { join, relative } from 'node:path';

/**
 * Mirrors the input tree under the output directory. The video extension is kept so that
 * `clip.mp4` and `clip.mov` in the same directory get different thumbnails.
 */
export function thumbnailPathFor(videoPath: string, inputDir: string, outputDir: string): string {
  return join(outputDir, `${relative(inputDir, videoPath)}.jpg`);
}
