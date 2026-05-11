#!/usr/bin/env node
/**
 * Second Brain Setup
 * Asks a series of questions and generates personalized wiki files + .env
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const ROOT = path.join(__dirname, '..');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

const ask = (question) => new Promise((resolve) => {
  rl.question(question, (answer) => resolve(answer.trim()));
});

const askList = async (prompt, hint = 'comma-separated') => {
  const raw = await ask(`${prompt} (${hint}): `);
  return raw.split(',').map(s => s.trim()).filter(Boolean);
};

const slug = (str) => str.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');

const today = () => new Date().toISOString().slice(0, 10);

// --- File writers ---

function writeOverview(name, role, projects, goals, interests) {
  const projectLinks = projects.map(p => `- [[projects/${slug(p)}]]`).join('\n');
  const goalLinks = goals.map((g, i) => `${i + 1}. [[goals/${slug(g)}]]`).join('\n');
  const interestLinks = interests.map(i => `[[interests/${slug(i)}]]`).join(' · ');

  return `---
title: "Overview"
tags: [meta, dashboard]
created: ${today()}
updated: ${today()}
---

# Overview — ${name}'s Brain

> Dashboard updated ${today()}. High-level snapshot.

## Current Status
**${role}**

## Top Priorities
${projectLinks}

## Goals This Year
${goalLinks}

## Active Interests
${interestLinks}

## Activity
- [[activity/log]] — Fitness and activity tracking

## Needs Attention
_(Flag anything stalled or overdue here.)_
`;
}

function writeIndex(projects, goals, interests) {
  const projectLines = projects.map(p => `- [[projects/${slug(p)}]] 🟢 Active — ${p}`).join('\n');
  const goalLines = goals.map(g => `- [[goals/${slug(g)}]] 🟢 ${g}`).join('\n');
  const interestLines = interests.map(i => `- [[interests/${slug(i)}]] — ${i}`).join('\n');

  return `---
title: "Index"
tags: [meta]
created: ${today()}
updated: ${today()}
---

# Index

## Overview
- [[overview]] — Dashboard / high-level snapshot

## Projects
${projectLines}

## Areas
- [[areas/personal-finance]] 🟢 Active — Budgeting, investing, financial goals

## Interests
${interestLines}

## Goals
${goalLines}

## Activity
- [[activity/log]] 🟢 Active — Tracking workouts and activities

## People
_(Add notes about key people here.)_

## Learning
_(Add learning pages as you study topics or take courses.)_

## Meta
- [[index]] — This page
- [[log]] — Chronological activity log
- [[inbox]] — Quick capture / triage queue
`;
}

function writeProject(name) {
  return `---
title: "${name}"
tags: [project]
created: ${today()}
updated: ${today()}
status: active
---

# ${name}

One-line summary of the project.

## Status
🟢 Active

## Tasks
- [ ] First task

## Notes
_Details, decisions, links, references._

## Log
- \`${today()}\` — Project created
`;
}

function writeGoal(name) {
  return `---
title: "${name}"
tags: [goal]
created: ${today()}
updated: ${today()}
status: active
---

# ${name}

What you want to achieve and why.

## Timeline
Key dates and milestones.

## Progress Markers
- [ ] Milestone 1
- [ ] Milestone 2

## Related
_(Link related projects or interests.)_
`;
}

function writeInterest(name) {
  return `---
title: "${name}"
tags: [interest]
created: ${today()}
updated: ${today()}
status: active
---

# ${name}

What fascinates you about this.

## Resources
Links, articles, tools, people to follow.

## Exploration Notes
What you've learned, what you want to dig into next.
`;
}

function writeLog(name) {
  return `---
title: "Log"
tags: [meta, log]
created: ${today()}
updated: ${today()}
---

# Log

Chronological, append-only record of activity in this wiki.

## [${today()}] bootstrap | Initial wiki seed
Seeded the wiki for ${name}. Created pages for projects, goals, and interests.
`;
}

function writePlist(rootDir) {
  const scriptPath = path.join(rootDir, 'scripts', 'run-import.sh');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.secondbrain.import</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>${scriptPath}</string>
  </array>
  <key>StartInterval</key>
  <integer>3600</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${rootDir}/import-log.txt</string>
  <key>StandardErrorPath</key>
  <string>${rootDir}/import-log.txt</string>
</dict>
</plist>
`;
}

function writeEnv(telegram, strava, nvidia) {
  const lines = ['# Your secrets — DO NOT COMMIT THIS FILE', ''];
  if (nvidia) {
    lines.push(`# NVIDIA API Key (for AI summaries) — https://build.nvidia.com`);
    lines.push(`NVIDIA_API_KEY=${nvidia}`);
    lines.push('');
  }
  if (telegram.token) {
    lines.push(`# Telegram Bot Token — from @BotFather`);
    lines.push(`TELEGRAM_BOT_TOKEN=${telegram.token}`);
    lines.push(`# Your Telegram Chat ID — from @userinfobot`);
    lines.push(`TELEGRAM_CHAT_ID=${telegram.chatId}`);
    lines.push('');
  }
  if (strava.clientId) {
    lines.push(`# Strava API credentials — https://www.strava.com/settings/api`);
    lines.push(`STRAVA_CLIENT_ID=${strava.clientId}`);
    lines.push(`STRAVA_CLIENT_SECRET=${strava.clientSecret}`);
    lines.push('');
  }
  return lines.join('\n');
}

// --- Main ---

async function main() {
  console.log('\n🧠 Second Brain Setup\n');
  console.log('Answer a few questions to generate your personalized wiki.\n');

  const name = await ask('Your name: ');
  const role = await ask('Your current role / school / job (e.g. "CS Student at MIT"): ');

  console.log('\n--- Projects ---');
  const projects = await askList('Active projects (name them briefly)', 'e.g. My App, Research Paper');

  console.log('\n--- Goals ---');
  const goals = await askList('Main goals this year', 'e.g. Land a job, Ship a product');

  console.log('\n--- Interests ---');
  const interests = await askList('Your interests / hobbies', 'e.g. Running, Machine Learning, Cooking');

  console.log('\n--- Integrations ---');
  const useTelegram = (await ask('Set up Telegram capture? (y/n): ')).toLowerCase() === 'y';
  const useStrava = (await ask('Set up Strava fitness sync? (y/n): ')).toLowerCase() === 'y';
  const useNvidia = (await ask('Set up NVIDIA AI summaries? (y/n): ')).toLowerCase() === 'y';

  const telegram = { token: '', chatId: '' };
  const strava = { clientId: '', clientSecret: '' };
  let nvidia = '';

  if (useTelegram) {
    console.log('\n  Telegram: message @BotFather on Telegram to create a bot and get a token.');
    console.log('  Then message @userinfobot to get your Chat ID.\n');
    telegram.token = await ask('  Bot token: ');
    telegram.chatId = await ask('  Chat ID: ');
  }
  if (useStrava) {
    console.log('\n  Strava: go to https://www.strava.com/settings/api to create an API app.\n');
    strava.clientId = await ask('  Client ID: ');
    strava.clientSecret = await ask('  Client Secret: ');
  }
  if (useNvidia) {
    console.log('\n  NVIDIA NIM: get a free key at https://build.nvidia.com\n');
    nvidia = await ask('  API Key: ');
  }

  // Shell aliases
  console.log('\n--- Shell Shortcuts ---');
  const addAliases = (await ask('Add "today" and "week" terminal shortcuts? (y/n): ')).toLowerCase() === 'y';

  // Auto-import via launchd (macOS only)
  let setupLaunchd = false;
  if (useTelegram && process.platform === 'darwin') {
    setupLaunchd = (await ask('Auto-import Telegram every hour via launchd? (y/n): ')).toLowerCase() === 'y';
  }

  rl.close();

  // Write files
  console.log('\n✍️  Writing wiki files...\n');

  const write = (relPath, content) => {
    const full = path.join(ROOT, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
    console.log(`  ✓ ${relPath}`);
  };

  write('wiki/overview.md', writeOverview(name, role, projects, goals, interests));
  write('wiki/index.md', writeIndex(projects, goals, interests));
  write('wiki/log.md', writeLog(name));

  for (const p of projects) write(`wiki/projects/${slug(p)}.md`, writeProject(p));
  for (const g of goals) write(`wiki/goals/${slug(g)}.md`, writeGoal(g));
  for (const i of interests) write(`wiki/interests/${slug(i)}.md`, writeInterest(i));

  if (useTelegram || useStrava || useNvidia) {
    write('.env', writeEnv(telegram, strava, nvidia));
  }

  // Shell aliases
  if (addAliases) {
    console.log('\n✍️  Adding shell shortcuts...\n');
    const shell = process.env.SHELL || '';
    const rcFile = shell.includes('zsh')
      ? path.join(process.env.HOME, '.zshrc')
      : path.join(process.env.HOME, '.bashrc');

    const aliasBlock = [
      '',
      '# Second Brain shortcuts',
      `alias today='node ${path.join(ROOT, 'scripts', 'daily-tasks.js')}'`,
      `alias week='node ${path.join(ROOT, 'scripts', 'weekly-summary.js')}'`,
    ].join('\n');

    const existing = fs.existsSync(rcFile) ? fs.readFileSync(rcFile, 'utf8') : '';
    if (existing.includes('Second Brain shortcuts')) {
      console.log(`  ⚠  Shortcuts already present in ${rcFile}, skipping.`);
    } else {
      fs.appendFileSync(rcFile, aliasBlock + '\n');
      console.log(`  ✓ Added aliases to ${rcFile}`);
      console.log(`  ✓ Run: source ${rcFile}  (or open a new terminal)`);
    }
  }

  // launchd auto-import
  if (setupLaunchd) {
    console.log('\n✍️  Setting up launchd auto-import...\n');
    const { execSync } = require('child_process');
    const plistDir = path.join(process.env.HOME, 'Library', 'LaunchAgents');
    const plistPath = path.join(plistDir, 'com.secondbrain.import.plist');
    fs.mkdirSync(plistDir, { recursive: true });
    fs.writeFileSync(plistPath, writePlist(ROOT));
    console.log(`  ✓ Wrote ${plistPath}`);
    try {
      // Unload first in case it was previously loaded
      execSync(`launchctl unload "${plistPath}" 2>/dev/null; launchctl load "${plistPath}"`);
      console.log('  ✓ Loaded — Telegram will be imported automatically every hour');
    } catch {
      console.log(`  ⚠  Could not load automatically. Run manually:\n     launchctl load "${plistPath}"`);
    }
  }

  console.log('\n✅ Done! Your wiki is ready.\n');
  console.log('Next steps:');
  console.log('  • Open this folder in Obsidian for the best experience');
  if (addAliases) {
    console.log('  • Type "today" in a new terminal to run your daily summary');
    console.log('  • Type "week" in a new terminal to generate your weekly review');
  }
  if (useTelegram && !setupLaunchd) console.log('  • Run: node scripts/daily-import.js  (imports Telegram messages)');
  if (useStrava)                     console.log('  • Run: node scripts/import-strava.js  (syncs Strava activity)');
  console.log('');
}

main().catch((err) => { console.error(err); process.exit(1); });
