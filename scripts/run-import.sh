#!/bin/bash
# Wrapper script for launchd
# Ensures environment variables are loaded and runs the import

# Load your shell profile to get env vars (TELEGRAM_*)
source ~/.zshrc

# Change to repo root (parent of the scripts/ directory)
REPO_ROOT="$( cd "$( dirname "${BASH_SOURCE[0]}" )/.." && pwd )"
cd "$REPO_ROOT"

# Run the import
/usr/bin/node scripts/daily-import.js

# Optional: Log output to a file for debugging
# echo "Import ran at $(date)" >> "$REPO_ROOT/import-log.txt"
