#!/usr/bin/env bash
# [139] Proves a real ClamAV scan on UAT after a rollout. Asks the app's scanner check (GET $url/api/health/scanner),
# which streams the EICAR anti-virus test string to clamd beside the app, and fails naming the reason unless clamd
# detected it. While another call's check is still running, the app answers 503 with isRunning: the step asks again
# every 5 s (never past its 150 s limit). It logs how long the check waited for clamd to start and how long the scan
# took. Signatures more than 3 days old are a warning, not a failure, and so is a scan slower than its 15 s budget.
# [142] When the app asked clamd to reload signatures more than 2 days old, the step says so.
# Reads no secret and prints none: the check is public, takes no input and answers nothing about where clamd is.
# Usage: url=https://<UAT host> bash scripts/uat-scanner-check.sh
set -uo pipefail

: "${url:?Set url to the public address of the app}"
check="$url/api/health/scanner"
# The app waits up to 90 s for clamd to open its port (it loads its signatures first), then 10 s for each command.
max_seconds=150
retry_seconds="${SCANNER_CHECK_RETRY_SECONDS:-5}"
budget_ms=15000
# The app marks signatures stale after SCANNER_SIGNATURES_STALE_DAYS (src/lib/constants.ts); this names it in the log.
stale_days=3
deadline=$((SECONDS + max_seconds))

field() { jq -r "$1" <<<"$body" 2>/dev/null; }
holds() { jq -e "$1" <<<"$body" >/dev/null 2>&1; }
seconds() { jq -r "($1 // 0) / 100 | round / 10" <<<"$body"; }

while :; do
  left=$((deadline - SECONDS))
  if [ "$left" -le 0 ]; then
    echo "::error::The scanner check at $check was still running after ${max_seconds} s."
    exit 1
  fi
  body="$(curl -sS --max-time "$left" "$check")" ||
    { echo "::error::The scanner check at $check did not answer."; exit 1; }
  holds '.isRunning == true' || break
  left=$((deadline - SECONDS))
  wait_seconds=$((left <= 0 ? 0 : retry_seconds < left ? retry_seconds : left))
  echo "Another call's scanner check is running; asking again in ${wait_seconds} s."
  sleep "$wait_seconds"
done

status="$(field '.status // empty')"
if [ -z "$status" ]; then
  echo "::error::The scanner check at $check did not answer with a scan result."
  exit 1
fi
timing="Waited $(seconds .startupWaitMs) s for the scanner to start; the scan took $(seconds .scanMs) s."
if ! holds '.isPassed == true'; then
  echo "::error::ClamAV did not pass the real-scan check ($status): $(field .message) $timing"
  exit 1
fi

echo "$(field .message) Detected as $(field .detectedAs); signatures version $(field .signatures.version) from $(field .signatures.date). $timing"
if holds '.signatures.isStale == true'; then
  echo "::warning::The signatures ClamAV loaded at start-up (version $(field .signatures.version)) are from $(field .signatures.date), more than ${stale_days} days old. They come with the clamav image, fixed at its upstream build (copied once into the registry): check the clamav container's log for \"Database correctly reloaded\" (freshclam's update loaded; run the UAT ClamAV log workflow), or import the image again."
fi
if holds '.isReloadRequested == true'; then
  # [142] freshclam may have fetched newer signatures before clamd was listening, so clamd was never told to load them.
  echo "The signatures are more than 2 days old, so ClamAV was asked to load the ones freshclam has fetched since it started. Ask $check again in a few minutes to see them."
fi
if holds ".scanMs > $budget_ms"; then
  echo "::warning::The scan took $(field .scanMs) ms, over its ${budget_ms} ms budget."
fi
