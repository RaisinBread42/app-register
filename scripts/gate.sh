#!/usr/bin/env bash
# Lint + type check + tests, one command. Exit 0 only when all pass. `--full` runs the whole test suite.
# Commands come from .claude/gate.conf (written by the project-setup skill):
#   LINT_CMD="npm run lint"
#   TYPECHECK_CMD="npx tsc --noEmit"
#   TEST_CMD="npm test"
# Leave a command empty to skip that check.

set -u
cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)" || exit 1

conf=".claude/gate.conf"
if [ ! -f "$conf" ]; then
  echo "gate: $conf not found. Run the project-setup skill first."
  exit 1
fi

LINT_CMD="" TYPECHECK_CMD="" TEST_CMD="" FULL_TEST_CMD=""
# shellcheck disable=SC1090
. "./$conf"
# --full: the whole test suite instead of the tests affected by changes (the batch gate on main).
if [ "${1:-}" = "--full" ]; then TEST_CMD="$FULL_TEST_CMD"; fi

# One gate at a time: a second run (the Stop hook while another gate is going) waits for the first to finish.
# The checks get no copy of the lock (9>&- below), so a process they leave behind cannot hold it.
exec 9>"$(git rev-parse --git-dir)/gate.lock"
if command -v flock >/dev/null; then flock 9; fi

failed=""
# Taken before the checks run, so an edit made while they run is never recorded as passed.
fingerprint="$(bash scripts/tree-fingerprint.sh)"

run_check() {
  name="$1" cmd="$2"
  if [ -z "$cmd" ]; then
    echo "gate: $name skipped (no command set)"
    return
  fi
  echo "gate: $name → $cmd"
  out="$(bash -c "$cmd" 2>&1 9>&-)"
  if [ $? -ne 0 ]; then
    echo "gate: $name FAILED. Last 40 lines:"
    echo "$out" | tail -n 40
    failed="$failed $name"
  else
    echo "gate: $name passed"
  fi
}

run_check lint "$LINT_CMD"
run_check typecheck "$TYPECHECK_CMD"
run_check tests "$TEST_CMD"

if [ -n "$failed" ]; then
  echo "gate: FAILED:$failed"
  exit 1
fi
# The Stop hook skips the gate while the code still matches this (.claude/hooks/stop-gate.sh).
echo "$fingerprint" > "$(git rev-parse --git-dir)/gate-passed"
echo "gate: all checks passed"
