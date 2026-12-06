#!/usr/bin/env bash
# Stop hook: Claude can't finish while files are changed and the gate fails.
# Exit 2 sends the gate output back to Claude so it keeps fixing.
# After 3 failed attempts in a row it lets Claude stop, but tells you the work is NOT done.

input="$(cat)"
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0

# Nothing the gate checks changed (Claude only answered a question, or touched docs, Markdown, a local database file
# or the preview config): nothing to check. Lint, types and tests don't read those, so the gate would prove nothing.
changed="$(git status --porcelain --untracked-files=all 2>/dev/null | cut -c4- | sed -E 's/^.* -> //' \
  | grep -vE '^docs/|\.md$|^data/|^\.claude/launch\.json$')"
if [ -z "$changed" ]; then
  exit 0
fi

# A gate already running finishes first (scripts/gate.sh holds this lock), so its result can count below. The wait is
# capped so the wait plus a gate of our own stays inside the hook's timeout (.claude/settings.json): past it, not done.
lock="$(git rev-parse --git-dir 2>/dev/null)/gate.lock"
if command -v flock >/dev/null && ! flock -w 400 "$lock" true; then
  echo "You are not done: a gate is still running after 400 s. Wait for it, then stop again." >&2
  exit 2
fi

# The gate already passed on exactly this code (scripts/gate.sh records it): running it again proves nothing new.
passed="$(git rev-parse --git-dir 2>/dev/null)/gate-passed"
if [ -f "$passed" ] && [ "$(cat "$passed")" = "$(bash scripts/tree-fingerprint.sh)" ]; then
  exit 0
fi

session="$(printf '%s' "$input" | grep -oE '"session_id" *: *"[^"]*"' | head -1 | sed -E 's/.*"([^"]*)"$/\1/')"
counter="${TMPDIR:-/tmp}/claude-gate-${session:-default}"

# A fresh stop (not a retry caused by this hook) resets the counter.
if ! printf '%s' "$input" | grep -qE '"stop_hook_active" *: *true'; then
  rm -f "$counter"
fi

if out="$(bash scripts/gate.sh 2>&1)"; then
  rm -f "$counter"
  exit 0
fi

tries=$(( $(cat "$counter" 2>/dev/null || echo 0) + 1 ))
echo "$tries" > "$counter"

if [ "$tries" -ge 3 ]; then
  rm -f "$counter"
  echo '{"systemMessage": "Gate still failing after 3 attempts. The work is NOT done: run bash scripts/gate.sh to see why."}'
  exit 0
fi

{
  echo "You are not done: bash scripts/gate.sh failed. Fix the cause (not the check) and try again."
  echo "$out"
} >&2
exit 2
