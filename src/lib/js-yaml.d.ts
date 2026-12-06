/**
 * [132] The part of js-yaml 4 (approved as an app dependency, 6 Dec 2026) the app uses. js-yaml ships no types, and
 * @types/js-yaml would be another package, so only what is called is declared here.
 */
declare module 'js-yaml' {
  export type Schema = object;
  /** Every scalar is a string: no number, date or boolean is guessed from the text. */
  export const FAILSAFE_SCHEMA: Schema;
  export function load(text: string, options?: {schema?: Schema; filename?: string; json?: boolean}): unknown;
  export class YAMLException extends Error {
    reason: string;
    mark?: {line: number; column: number};
  }
}
