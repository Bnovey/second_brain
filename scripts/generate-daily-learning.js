#!/usr/bin/env node
const { execSync } = require('child_process');
const path = require('path');
const { applyRepoEnv } = require('./load-repo-env');

applyRepoEnv(__dirname);

const agentPath = path.join(__dirname, 'learning-agent.js');

try {
  execSync(`"${process.execPath}" "${agentPath}"`, {
    stdio: 'inherit',
    env: process.env,
  });
} catch (e) {
  console.error('Failed to generate learning topic:', e.message);
  process.exit(1);
}
