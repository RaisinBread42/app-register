#!/usr/bin/env bash
# [139] Proves a real ClamAV scan on UAT after a rollout. Asks the app's scanner check (GET $url/api/health/scanner),
# which streams the EICAR anti-virus test string to clamd beside the app, and fails naming the reason unless clamd
# detected it. Signatures more than 3 days old are a warning, not a failure, and so is a check slower than its budget.
# Reads no secret and prints none: the check is public, takes no input and answers nothing about where clamd is.
# Usage: url=https://<UAT host> bash scripts/uat-scanner-check.sh
set -uo pipefail

: "${url:?Set url to the public address of the app}"
check="$url/api/health/scanner"
# The app waits up to 90 s for clamd to open its port (it loads its signatures first), then 10 s for each command.
max_seconds=150
budget_seconds=15
started=$SECONDS

body="$(curl -sS --max-time "$max_seconds" "$check")" ||
  { echo "::error::The scanner check at $check did not answer."; exit 1; }
took=$((SECONDS - started))
field() { jq -r "$1" <<<"$body" 2>/dev/null; }
holds() { jq -e "$1" <<<"$body" >/dev/null 2>&1; }

status="$(field '.status // empty')"
if [ -z "$status" ]; then
  echo "::error::The scanner check at $check did not answer with a scan result."
  exit 1
fi
if ! holds '.isPassed == true'; then
  echo "::error::ClamAV did not pass the real-scan check ($status): $(field .message)"
  exit 1
fi

echo "$(field .message) Detected as $(field .detectedAs); signatures version $(field .signatures.version) from $(field .signatures.date). The check took ${took} s."
if holds '.signatures.isStale == true'; then
  echo "::warning::ClamAV's signatures (version $(field .signatures.version)) are from $(field .signatures.date), more than 3 days old: check that freshclam in the clamav container reaches database.clamav.net."
fi
if [ "$took" -gt "$budget_seconds" ]; then
  echo "::warning::The scanner check took ${took} s, over its ${budget_seconds} s budget (clamd was probably still loading its signatures)."
fi
