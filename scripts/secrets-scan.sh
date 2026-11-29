#!/usr/bin/env bash
# [47] Secrets scan (spec §11 Security): fails when a tracked file holds something shaped like a real credential.
# It looks for token formats, not words. It fails closed: a file it cannot read, or a grep without -P, is a failure,
# never "clean". Every tracked text file is read, tests included; NUL bytes are dropped first, so UTF-16 text is read too.
# A fictional token a test needs is allowed by putting "secrets-scan: allow" on its line.
# It checks the files at this commit, not history: GitHub secret scanning covers what was pushed before.
# Usage: bash scripts/secrets-scan.sh   (exit 1 and the file and line of each match, never the line itself)
set -uo pipefail
# Bytes, not characters: in a UTF-8 locale grep calls a file with invalid UTF-8 "binary" and stops printing its lines.
export LC_ALL=C

ALLOW_MARKER='secrets-scan: allow'
BINARY_FILES='\.(png|jpe?g|gif|ico|pdf|woff2?|ttf|otf|zip)$'
# An App Register key or session token: its prefix and the 43 base64url characters of 32 random bytes, with at
# least one capital or digit (a placeholder such as ar_replace-with-the-key has none).
RANDOM_43='(?=[A-Za-z0-9_-]{0,42}[A-Z0-9])[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])'
patterns=(
  '-----BEGIN ([A-Z]+ )?PRIVATE KEY-----'
  'AKIA[0-9A-Z]{16}'
  'gh[pousr]_[A-Za-z0-9]{36,}'
  'github_pat_[A-Za-z0-9_]{60,}'
  'xox[abprs]-[A-Za-z0-9-]{10,}'
  '(?i:AccountKey|accesskey)=[A-Za-z0-9+/]{40,}={0,2}'
  'SharedAccessSignature=[^"'"'"'\s]{20,}'
  '[?&]sig=[A-Za-z0-9%+/=]{30,}'
  'sk-(?:proj-|ant-[a-z0-9]+-)?[A-Za-z0-9_-]{32,}'
  'eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}'
  "(?<![A-Za-z0-9_-])ars?_${RANDOM_43}"
  # A connection string with a password, unless it is local, the word "password" or a template's \${…}.
  'postgres(?:ql)?://[^:/@\s"'"'"']+:(?!password@|\$\{)[^@\s"'"'"']+@(?!localhost[:/]|127\.0\.0\.1[:/])'
  'CREDENTIALS_KEY\s*[=:]\s*["'"'"']?[A-Za-z0-9+/]{43}='
)
regex=$(IFS='|'; echo "${patterns[*]}")

if ! echo 'x' | grep -qP 'x' 2>/dev/null; then
  echo "secrets-scan: needs GNU grep with -P (Perl regular expressions); nothing was scanned"
  exit 2
fi

found=0
failed=0
while IFS= read -r -d '' file; do
  # A file deleted in the working tree holds nothing to leak.
  [ -e "$file" ] || continue
  if [ ! -r "$file" ]; then
    echo "secrets-scan: cannot read $file"
    failed=1
    continue
  fi
  matches=$(tr -d '\000' < "$file" | grep -anP -- "$regex")
  status=$?
  if [ "$status" -gt 1 ]; then
    echo "secrets-scan: could not scan $file"
    failed=1
    continue
  fi
  [ "$status" -eq 0 ] || continue
  kept=$(printf '%s\n' "$matches" | grep -vF -- "$ALLOW_MARKER")
  if [ -n "$kept" ]; then
    # A match always names its line; if one ever does not, it still counts as found.
    lines=$(printf '%s\n' "$kept" | grep -oE '^[0-9]+' | paste -sd, -)
    echo "$file: line ${lines:-unknown} (hidden)"
    found=1
  fi
done < <(git ls-files -z | grep -zvE "$BINARY_FILES")

if [ "$failed" -ne 0 ]; then
  echo "secrets-scan: some files could not be scanned (above), so the result is not clean"
  exit 2
fi
if [ "$found" -ne 0 ]; then
  echo "secrets-scan: something shaped like a credential is in a tracked file (above). Remove it and rotate it, or mark a fictional one with \"$ALLOW_MARKER\"."
  exit 1
fi
echo "secrets-scan: clean"
