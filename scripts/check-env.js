#!/usr/bin/env node
/**
 * Run from repo root:  node scripts/check-env.js
 * Prints whether expected env vars are set (never prints secret values).
 */
const fs = require('fs');
const path = require('path');
const { applyRepoEnv } = require('./load-repo-env');

applyRepoEnv(__dirname);

const keys = [
  'NVIDIA_API_KEY',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID',
];

const root = path.join(__dirname, '..');
console.log(`Brain repo: ${root}\n`);

for (const k of keys) {
  const v = process.env[k];
  const ok = !!(v && String(v).trim());
  console.log(`${ok ? '✓' : '✗'} ${k}${ok ? ' (set)' : ' (missing or empty)'}`);
}

// Strava: ongoing sync uses tokens in .strava_token (created on first successful OAuth).
// STRAVA_* in .env is for the initial exchange (or scripts that read env for refresh).
let stravaTokenOk = false;
try {
  const p = path.join(root, '.strava_token');
  if (fs.existsSync(p)) {
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    stravaTokenOk = !!(j && (j.refresh_token || j.access_token));
  }
} catch (_) {
  stravaTokenOk = false;
}
const stravaEnvId = !!(process.env.STRAVA_CLIENT_ID && String(process.env.STRAVA_CLIENT_ID).trim());
console.log(
  `${stravaTokenOk ? '✓' : '✗'} Strava${stravaTokenOk ? ' (.strava_token — sync ready)' : ' (no usable .strava_token yet)'}` +
    (stravaEnvId ? '  [STRAVA_CLIENT_ID also in .env]' : ''),
);
