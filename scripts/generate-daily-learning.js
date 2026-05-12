#!/usr/bin/env node
const { execSync } = require('child_process');
const path = require('path');

const agentPath = path.join(__dirname, 'learning-agent.js');

try {
  execSync(`node "${agentPath}"`, { 
    stdio: 'inherit',
    env: process.env 
  });
} catch (e) {
  console.error('Failed to generate learning topic:', e.message);
  process.exit(1);
}
