import {readFileSync} from 'node:fs';
import path from 'node:path';
import {NO_APP_VERSION} from '@/lib/constants';

/** Where `next build` writes the build's id; the image runs `next start` from the app's folder, so it is there. */
const BUILD_ID_FILE = path.join(process.cwd(), '.next', 'BUILD_ID');

/** [149] The build id in a file, or '' when there is none (no build yet, as in unit tests and `next dev`). */
export function buildIdFrom(file: string): string {
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    return NO_APP_VERSION;
  }
}

let runningVersion: string | null = null;

/** [149] The running build's version, read once: a deploy starts a new server, so it never changes while one runs. */
export function appVersion(): string {
  runningVersion ??= buildIdFrom(BUILD_ID_FILE);
  return runningVersion;
}
