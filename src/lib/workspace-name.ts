import {WORKSPACE_NAME_MAX_LENGTH} from '@/lib/constants';

/** [111] Control characters (line breaks, tabs, NUL) and Unicode line and paragraph separators: a name is one line. */
const NOT_ONE_LINE = /[\p{Cc}\p{Zl}\p{Zp}]/u;

/**
 * [81] The one rule for a workspace's name, in the API and on the sign-in page's form, with every auth provider: text,
 * required once trimmed, at most WORKSPACE_NAME_MAX_LENGTH characters, and one line of plain text ([111]: names now
 * come from strangers). Why `value` is not a name, in words; null when it is one.
 */
export function workspaceNameProblem(value: unknown): string | null {
  if (typeof value !== 'string') {
    return 'Invalid name';
  }
  const name = value.trim();
  if (name === '') {
    return 'Name is required';
  }
  if (name.length > WORKSPACE_NAME_MAX_LENGTH) {
    return `Name is longer than ${WORKSPACE_NAME_MAX_LENGTH} characters`;
  }
  return NOT_ONE_LINE.test(name) ? 'The name must be one line of text' : null;
}
