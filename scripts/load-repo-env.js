/**
 * Load key=value pairs from repo-root `.env` into a plain object.
 * Does not override keys already set in `process.env` (shell wins).
 */
const fs = require('fs');
const path = require('path');

function loadRepoEnv(scriptDir = __dirname) {
  const envPath = path.join(scriptDir, '..', '.env');
  const out = {};
  if (!fs.existsSync(envPath)) return out;
  const text = fs.readFileSync(envPath, 'utf8');
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq === -1) continue;
    const key = t.slice(0, eq).trim();
    let val = t.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) out[key] = val;
  }
  return out;
}

/** Merge repo `.env` into `process.env` only where the variable is missing or empty. */
function applyRepoEnv(scriptDir = __dirname) {
  const fromFile = loadRepoEnv(scriptDir);
  for (const [k, v] of Object.entries(fromFile)) {
    if (v === undefined || v === '') continue;
    if (process.env[k] === undefined || process.env[k] === '') process.env[k] = v;
  }
}

module.exports = { loadRepoEnv, applyRepoEnv };
