# Second Brain

A personal knowledge management system powered by **NVIDIA Llama 3.1**, **Telegram**, and **Strava**. It automatically captures thoughts, sorts them with AI, tracks fitness, and generates weekly summaries.

## Features

- 📱 **Capture**: Send messages to Telegram → Auto-imports to your log.
- 🧠 **AI Triage**: Automatically sorts thoughts into `tasks/`, `ideas/`, `learning/`, etc.
- 🏃 **Fitness Sync**: Imports Strava runs/rides to `activity/log.md`.
- 📅 **Weekly Summary**: Generates an AI-powered summary of your week.
- 🔒 **Private**: All data lives locally in markdown files.

## Quick Start

### 1. Clone
```bash
git clone https://github.com/YOUR_USERNAME/second-brain-template.git my-brain
cd my-brain
```

### 2. Run Setup
The setup script asks you a few questions and generates your personalized wiki + `.env` in one shot:
```bash
node scripts/setup.js
```

It will ask for:
- Your name and current role
- Active projects, goals, and interests (generates a wiki page for each)
- Which integrations you want (Telegram, Strava, NVIDIA) and prompts for those keys

No `npm install` needed — runs on native Node.js modules.

### 3. Open in Obsidian
Point Obsidian at this folder as a vault to get wikilinks, graph view, and search.

### 4. Run Commands
- **Import Telegram messages**: `node scripts/daily-import.js`
- **Sync Strava activity**: `node scripts/import-strava.js`
- **Weekly summary**: `node scripts/weekly-summary.js`
- **AI triage inbox**: `node scripts/triage-agent.js`

## Automation (macOS)
Use `launchd` to run the Telegram import automatically. Create a plist at `~/Library/LaunchAgents/com.yourbrain.import.plist` pointing to `scripts/run-import.sh`, then load it with `launchctl load`.

## Folder Structure
- `wiki/`: Your knowledge base (Log, Projects, Ideas, Tasks).
- `scripts/`: Automation scripts (Import, Triage, Summary).
- `.env`: **Your secrets (DO NOT COMMIT)**.

## License
MIT
