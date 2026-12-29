#!/usr/bin/env bash
# Used by .github/workflows/deploy.yml: writes the PRODUCTION_ENV secret (the contents
# of the live .env) to .env, after checking it really is the live project's.
set -euo pipefail

if [ -z "${PRODUCTION_ENV:-}" ]; then
  echo "::warning::Not deployed: the PRODUCTION_ENV secret isn't set yet (see README, Automatic deploys)."
  echo "ready=false" >> "$GITHUB_OUTPUT"
  exit 0
fi
# Tidy what copying can add: Windows line ends, an invisible first character, "export ", spaces around "=".
printf '%s\n' "$PRODUCTION_ENV" | tr -d '\r' |
  sed -E $'1s/^\xEF\xBB\xBF//; s/^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=[[:space:]]*/\\2=/' > .env

value() { sed -nE "s/^$1=//p" .env | tail -1 | sed -E "s/[[:space:]]+$//; s/^[\"'](.*)[\"']$/\1/"; }
fail() { echo "::error::PRODUCTION_ENV: $1"; exit 1; }

missing=()
for name in VITE_FB_PROJECT_ID VITE_FB_API_KEY VITE_FB_AUTH_DOMAIN VITE_FB_DATABASE_URL VITE_FB_APP_ID VITE_YT_API_KEY; do
  [ -n "$(value $name)" ] || missing+=("$name")
done
if [ ${#missing[@]} -gt 0 ]; then
  # Names only, never values.
  found="$(sed -nE 's/^([A-Za-z_][A-Za-z0-9_]*)=.+/\1/p' .env | paste -sd' ' -)"
  fail "missing or empty: ${missing[*]}. Names found with a value: ${found:-none}. Each line must look like NAME=value."
fi
[ "$(value VITE_FB_PROJECT_ID)" = "$PROJECT" ] || fail "VITE_FB_PROJECT_ID must be $PROJECT."
[ "$(value VITE_USE_EMULATORS)" != "true" ] || fail "VITE_USE_EMULATORS must be false for the live site."

# A Firebase app id looks like 1:<project number>:web:<id>.
number="$(value VITE_FB_APP_ID | cut -d: -f2 -s)"
[[ "$number" =~ ^[0-9]+$ ]] || fail "VITE_FB_APP_ID should look like 1:123456789:web:abc123."
{ echo "ready=true"; echo "project_number=$number"; } >> "$GITHUB_OUTPUT"
