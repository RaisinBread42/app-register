#!/usr/bin/env bash
# The local gate's tests: only the test files a change touches directly, never the files that merely import them.
# A changed test file runs; a changed source file runs the tests beside it (foo.ts → foo.test.ts, foo.*.test.ts).
# CI runs the whole suite on every PR, so whatever imports a changed module is still tested before a merge.
set -u
changed="$( { git diff --name-only origin/main...HEAD; git diff --name-only HEAD; git ls-files --others --exclude-standard; } | sort -u)"
tests=""
for file in $changed; do
  case "$file" in
    *.test.ts|*.test.tsx) [ -f "$file" ] && tests="$tests $file" ;;
    *.ts|*.tsx)
      base="${file%.*}"
      for test in "$base".test.ts "$base".test.tsx "$base".*.test.ts "$base".*.test.tsx; do
        [ -f "$test" ] && tests="$tests $test"
      done ;;
  esac
done
tests="$(echo "$tests" | tr ' ' '\n' | sed '/^$/d' | sort -u | tr '\n' ' ')"
if [ -z "$tests" ]; then
  echo "No test files beside the changed files: CI runs the full suite."
  exit 0
fi
echo "Running: $tests"
# shellcheck disable=SC2086
exec npx vitest run $tests --passWithNoTests --maxWorkers=4
