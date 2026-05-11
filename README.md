# Second Brain

A personal knowledge management system built on plain markdown files. Send thoughts to Telegram from your phone, sync workouts from Strava, and let an AI agent sort everything into the right place. All data lives locally — no SaaS, no subscriptions.

---

## How It Works

```
Phone (Telegram) ──▶ daily-import.js ──▶ wiki/log.md
Strava            ──▶ import-strava.js ──▶ wiki/activity/log.md
                                               │
                                        triage-agent.js (NVIDIA AI)
                                               │
                         ┌─────────────────────┼──────────────────────┐
                         ▼                     ▼                      ▼
                  wiki/tasks/         wiki/ideas/            wiki/learning/
                  wiki/projects/      wiki/health/           wiki/people/
                         │
                  weekly-summary.js ──▶ wiki/weekly-reviews/YYYY-W##.md
```

1. You send messages to your Telegram bot throughout the day — quick thoughts, tasks, ideas, things you learned.
2. `daily-import.js` runs every 30 minutes and appends them to `wiki/log.md`, grouped by date.
3. `triage-agent.js` reads unprocessed log entries and uses AI to route them: tasks go to `tasks/main-tasks.md`, ideas get their own page in `ideas/`, health notes go to `health/`, and so on.
4. `weekly-summary.js` pulls your log + Strava data and generates an AI-written review saved to `wiki/weekly-reviews/`.

The entire wiki is Obsidian-compatible — wikilinks, graph view, search, and templates all work out of the box.

---

## Requirements

- **Node.js** v18+ (uses native `fetch` — no `npm install` needed)
- **macOS** for the launchd auto-import (Linux/Windows users can set up a cron job instead)
- API keys for whichever integrations you want (all optional except what you use)

---

## Quick Start

### 1. Clone the repo

```bash
git clone https://github.com/YOUR_USERNAME/second-brain-template.git my-brain
cd my-brain
```

### 2. Run setup

```bash
node scripts/setup.js
```

The setup script walks you through everything interactively:

- Your name, role, projects, goals, and interests — generates a personalized wiki page for each
- Which integrations you want (Telegram, Strava, NVIDIA)
- Prompts for API keys and writes your `.env` file
- Optionally adds `today` and `week` shell aliases to your terminal
- Optionally installs a launchd job to auto-import Telegram every 30 minutes

After setup, open the folder as an Obsidian vault and you're ready to go.

---

## Terminal Shortcuts

If you chose to add aliases during setup, you can run from anywhere:

```bash
today   # AI summary of today's log entries
week    # Generate weekly review + sync Strava
```

To activate them in your current terminal session:

```bash
source ~/.zshrc   # or ~/.bashrc
```

---

## Integrations

### Telegram (Capture)

Send messages to a private Telegram bot from your phone. They get imported into `wiki/log.md` automatically.

**Setup:**
1. Message `@BotFather` on Telegram → `/newbot` → copy the token
2. Message `@userinfobot` → copy your Chat ID
3. Add both to your `.env`:
   ```
   TELEGRAM_BOT_TOKEN=123456:ABC...
   TELEGRAM_CHAT_ID=123456789
   ```

**Run manually:**
```bash
node scripts/daily-import.js
```

**Auto-import (macOS):** The setup script can install a launchd job that runs this every 30 minutes. To do it manually:
```bash
# The plist is written to ~/Library/LaunchAgents/com.secondbrain.import.plist
launchctl load ~/Library/LaunchAgents/com.secondbrain.import.plist
```

To stop auto-import:
```bash
launchctl unload ~/Library/LaunchAgents/com.secondbrain.import.plist
```

---

### Strava (Fitness)

Syncs your runs, rides, and swims into `wiki/activity/log.md`.

**Setup:**
1. Go to [strava.com/settings/api](https://www.strava.com/settings/api) and create an app
2. Add credentials to `.env`:
   ```
   STRAVA_CLIENT_ID=your-client-id
   STRAVA_CLIENT_SECRET=your-client-secret
   ```
3. Authorize once to get an auth code. Visit this URL in your browser (replace `YOUR_CLIENT_ID`):
   ```
   https://www.strava.com/oauth/authorize?client_id=YOUR_CLIENT_ID&response_type=code&redirect_uri=http://localhost&approval_prompt=force&scope=activity:read_all
   ```
   Copy the `code=` value from the redirect URL and add it to `.env`:
   ```
   STRAVA_AUTH_CODE=your-auth-code
   ```
4. Run once to exchange the code for a persistent token:
   ```bash
   node scripts/import-strava.js
   ```
   This saves a token to `.strava_token` — you won't need the auth code again.

**Run manually:**
```bash
node scripts/import-strava.js
```

---

### NVIDIA NIM (AI)

Powers the triage agent and weekly summary using Llama 3.1. Free tier available.

**Setup:**
1. Get a free key at [build.nvidia.com](https://build.nvidia.com)
2. Add to `.env`:
   ```
   NVIDIA_API_KEY=nvapi-...
   ```

**Scripts that use it:**
- `triage-agent.js` — sorts log entries into the right wiki pages
- `daily-tasks.js` — generates a to-do list from today's log
- `weekly-summary.js` — writes your weekly review

---

## Scripts Reference

| Command | What it does |
|---|---|
| `node scripts/setup.js` | First-time setup — generates wiki + .env |
| `node scripts/daily-import.js` | Imports new Telegram messages into log.md |
| `node scripts/daily-tasks.js` | AI summary of today's log → terminal output |
| `node scripts/triage-agent.js` | AI sorts unprocessed log entries into wiki folders |
| `node scripts/import-strava.js` | Syncs recent Strava activities into activity/log.md |
| `node scripts/weekly-summary.js` | Runs triage + Strava sync + generates weekly review |

---

## Wiki Structure

```
wiki/
├── index.md          # Master catalog of all pages
├── log.md            # Append-only daily log (Telegram imports land here)
├── overview.md       # High-level dashboard — update weekly
├── inbox.md          # Quick capture — triage periodically
├── projects/         # Active projects (status, tasks, notes)
├── goals/            # Short and long-term goals with progress markers
├── interests/        # Hobby and topic deep-dives
├── ideas/            # Raw ideas — no filter, just capture
├── areas/            # Ongoing responsibilities (finance, health, etc.)
├── health/           # Fitness tracking, nutrition, mental health
├── learning/         # Notes from courses, books, articles
├── jobs/             # Work roles and internships
├── people/           # Key people and relationship notes
├── activity/         # Strava fitness log
└── weekly-reviews/   # AI-generated weekly summaries
```

Every page follows the same convention:

```yaml
---
title: "Page Title"
tags: [tag1, tag2]
created: YYYY-MM-DD
updated: YYYY-MM-DD
status: active   # active | stalled | done
---
```

Cross-references use Obsidian wikilink syntax: `[[projects/my-project]]`

---

## AI Triage

`triage-agent.js` reads unprocessed entries from `log.md` and routes them using AI:

| Log entry | Where it goes |
|---|---|
| "Buy groceries" | `tasks/main-tasks.md` as `- [ ]` |
| "Idea: build a habit tracker" | new page in `ideas/` |
| "Read about transformer architecture" | `learning/` |
| "Ran 5k this morning" | `health/` |
| "Met with Sarah from Acme" | `people/` |

The routing instructions live in `agents/triage-instructions.md` — edit that file to customize behavior for your workflow.

---

## Using with an LLM (Claude, ChatGPT, etc.)

`AGENTS.md` at the root is a schema file that tells an LLM how the wiki is structured. Drop it into any conversation along with your wiki files and ask the AI to:

- **Ingest** new information and create/update pages
- **Query** your knowledge base and synthesize answers
- **Triage** your inbox
- **Lint** the wiki for broken links, orphaned pages, and stale content
- **Generate** a weekly review

---

## License

MIT
