#!/usr/bin/env bash
# [126] Which e2e files one CI shard runs, as GitHub step outputs: `scope` (all, changed or none) and, for changed,
# `files` (one per line).
#
#   bash scripts/e2e-scope.sh <event name> <shard>
#
# - Not a PR (the workflow started by hand on main, after a batch of merges): all. The shard runs its share of every
#   e2e file (scripts/test-shards.mjs).
# - A PR that changes how the e2e suite runs (its support files, Playwright's config, the dependencies, this workflow):
#   all, as above.
# - Any other PR: the e2e files it adds or changes (a changed screenshot baseline counts as its file), dealt out across
#   the shards. A shard with none of them runs nothing: none.
#
# Run it from the repo root on GitHub's merge commit of the PR, checked out two commits deep: HEAD^1 is the base.
# Plain bash and git. Why and the rule: docs/quality/build-speed.md.
set -euo pipefail

EVENT="$1"
SHARD="$2"
SHARD_COUNT=6
PULL_REQUEST_EVENT='pull_request'

# Files that change how every e2e file runs. The e2e support files are the ones in e2e/ that are not *.e2e.ts.
E2E_SETUP='^(playwright\.config\.ts|package\.json|package-lock\.json|\.github/workflows/pr-checks\.yml|scripts/(e2e-scope\.sh|test-shards\.mjs))$|^e2e/[^/]+$'
E2E_FILE='\.e2e\.ts$'

if [ "$EVENT" != "$PULL_REQUEST_EVENT" ]; then
  echo 'scope=all'
  exit 0
fi

changed="$(git diff --name-only HEAD^1 HEAD)"
if grep -E "$E2E_SETUP" <<< "$changed" | grep -vqE "$E2E_FILE"; then
  echo 'scope=all'
  exit 0
fi

# Added or changed e2e files, and the files of changed screenshot baselines (e2e/<file>.e2e.ts-snapshots/...),
# still present on the PR, dealt out one per shard in turn.
mine="$(
  git diff --name-only --diff-filter=d HEAD^1 HEAD \
    | sed -nE 's#^(e2e/[^/]+\.e2e\.ts)(-snapshots/.*)?$#\1#p' \
    | sort -u \
    | while read -r file; do if [ -f "$file" ]; then echo "$file"; fi; done \
    | awk -v shard="$SHARD" -v count="$SHARD_COUNT" '(NR - 1) % count + 1 == shard'
)"

if [ -z "$mine" ]; then
  echo 'scope=none'
  exit 0
fi

echo 'scope=changed'
echo 'files<<E2E_FILES_END'
echo "$mine"
echo 'E2E_FILES_END'
