import {MANIFEST_FILE} from '@/lib/constants';

/**
 * [133] What Import package file sends: one file as it is, or a lockfile with its package.json as one body
 * (`{"lockfile", "packageJson"}`), which a yarn.lock needs to say which packages are direct and which are dev-only.
 */

export type PickedFile = {name: string; text: string};

/** Most files Import package file takes at once: a lockfile and its package.json. */
export const IMPORT_MAX_FILES = 2;

export function importBody(files: PickedFile[]): string {
  if (files.length === 1) {
    // [134] npm-shrinkwrap.json reads like package-lock.json: its name goes with it, so the tab names the right file.
    return files[0].name === MANIFEST_FILE.npmShrinkwrap ? JSON.stringify({lockfile: files[0].text, fileName: files[0].name}) : files[0].text;
  }
  const packageJson = files.find((file) => file.name === MANIFEST_FILE.packageJson);
  const lockfile = files.find((file) => file !== packageJson);
  if (files.length !== IMPORT_MAX_FILES || !packageJson || !lockfile) {
    throw new Error('Choose one package file, or a lockfile with its package.json');
  }
  return JSON.stringify({lockfile: lockfile.text, packageJson: packageJson.text, ...(lockfile.name === MANIFEST_FILE.npmShrinkwrap ? {fileName: lockfile.name} : {})});
}
