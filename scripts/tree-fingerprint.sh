#!/usr/bin/env bash
# Prints one hash for the code as it is now: the commit, the uncommitted changes and the untracked files.
# scripts/gate.sh records it when every check passes; the Stop hook skips the gate while it still matches.
set -u
cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)" || exit 1
{
  git rev-parse HEAD 2>/dev/null
  git diff HEAD --binary 2>/dev/null
  git ls-files --others --exclude-standard -z 2>/dev/null | xargs -0 -r sha1sum
} | sha1sum | cut -d' ' -f1
