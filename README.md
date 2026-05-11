# Second Brain

A personal knowledge management system powered by **NVIDIA Llama 3.1**, **Telegram**, and **Strava**. It automatically captures thoughts, sorts them with AI, tracks fitness, and generates weekly summaries.

## Features

- 📱 **Capture**: Send messages to Telegram → Auto-imports to your log.
- 🧠 **AI Triage**: Automatically sorts thoughts into `tasks/`, `ideas/`, `learning/`, etc.
- 🏃 **Fitness Sync**: Imports Strava runs/rides to `activity/log.md`.
- 📅 **Weekly Summary**: Generates an AI-powered summary of your week.
- 🔒 **Private**: All data lives locally in markdown files.

## Quick Start

### 1. Installation
```bash
git clone https://github.com/YOUR_USERNAME/Brain.git
cd Brain
```

### 2. Setup Secrets
1. Copy the example env file:
   ```bash
   cp .env.example .env
   ```
2. Open `.env` and fill in your keys:
   - `NVIDIA_API_KEY`: Get from [NVIDIA NIM](https://build.nvidia.com)
   - `TELEGRAM_BOT_TOKEN`: From @BotFather on Telegram
   - `TELEGRAM_CHAT_ID`: Your personal ID
   - `STRAVA_CLIENT_ID` & `SECRET`: From Strava API settings

### 3. Install Dependencies (if any)
Currently runs on native Node.js modules (`fs`, `path`, `child_process`), so **no `npm install` needed!**

### 4. Run Commands
- **Daily Summary**: `node scripts/daily-tasks.js`
- **Weekly Summary + Triage**: `node scripts/weekly-summary.js`
- **Manual Import**: `node scripts/daily-import.js`

## Automation (macOS)
Use `launchd` to run the Telegram import automatically. Create a plist at `~/Library/LaunchAgents/com.yourbrain.import.plist` pointing to `scripts/run-import.sh`, then load it with `launchctl load`.

## Folder Structure
- `wiki/`: Your knowledge base (Log, Projects, Ideas, Tasks).
- `scripts/`: Automation scripts (Import, Triage, Summary).
- `.env`: **Your secrets (DO NOT COMMIT)**.

## License
MIT
