#!/usr/bin/env bash
# Telegram poll + log append + triage (daily-import.js). Use from launchd hourly.
set -euo pipefail
cd "$(dirname "$0")/.." || exit 1
exec node scripts/daily-import.js
