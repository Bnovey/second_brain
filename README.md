# Second Brain

A personal knowledge management system built on plain markdown files. Send thoughts to Telegram from your phone, sync workouts from Strava, drive a terminal dashboard for daily tasks, and let an AI agent sort everything into the right place. All data lives locally — no SaaS, no subscriptions.

---

## How It Works

```
Phone (Telegram) ──▶ daily-import.js ──▶ wiki/log.md
Strava           ──▶ import-strava.js ──▶ wiki/activity/log.md
                                              │
                                       triage-agent.js (NVIDIA AI)
                                              │
                        ┌─────────────────────┼──────────────────────┐
                        ▼                     ▼                      ▼
                 wiki/tasks/         wiki/ideas/            wiki/learning/
                 wiki/projects/      wiki/health/           wiki/people/
                        │
                 ui-dashboard.js ──▶ interactive terminal UI
                 weekly-summary.js ──▶ wiki/weekly-reviews/YYYY-W##.md
                 learning-agent.js ──▶ wiki/daily-learning.md
```

1. You send messages to your Telegram bot throughout the day — quick thoughts, tasks, ideas, things you learned.
2. `daily-import.js` runs hourly and appends them to `wiki/log.md`, grouped by date.
3. `triage-agent.js` reads unprocessed log entries and uses AI to route them: tasks go to `tasks/main-tasks.md`, ideas get their own page in `ideas/`, learning notes land in `learning/`, and so on. By default it only routes to `tasks` / `learning` / `ideas` unless you opt in with a `@hint` (for example `@health Ran 5k`).
4. `ui-dashboard.js` is an interactive TUI for today’s tasks, carry-over, completed work, attached notes, the daily learning topic, and a notebook. Multi-select to complete tasks; add quick (💭) or detailed (📎) notes on a task; edit notes in place.
5. `learning-agent.js` proposes one new topic each morning, scoped to your interests and avoiding topics already in `wiki/learning/`.
6. `weekly-summary.js` pulls your log and Strava data and generates an AI-written review in `wiki/weekly-reviews/`.

The entire wiki is Obsidian-compatible — wikilinks, graph view, search, and templates all work out of the box.

---

## Requirements

- **Node.js** v18+ (uses native `fetch` — no `npm install` needed for the core scripts)
- **macOS** for the launchd examples (Linux or Windows can use cron or Task Scheduler instead)
- API keys only for the integrations you turn on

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

The setup script walks you through:

- Your name, role, projects, goals, and interests — generates personalized wiki pages
- Which integrations you want (Telegram, Strava, NVIDIA)
- Prompts for API keys and writes your `.env` file
- Optionally adds `today`, `week`, and `brain` shell aliases

### 3. Open the dashboard

```bash
./brain.sh
# or: node scripts/ui-dashboard.js
```

---

## Terminal shortcuts

If you added aliases during setup:

```bash
brain   # interactive dashboard
today   # AI summary of today’s log
week    # weekly review + Strava sync
```

Reload your shell config: `source ~/.zshrc` (or `~/.bashrc`).

---

## Integrations

### Telegram (capture)

Messages go to `wiki/log.md`.

**Setup:** create a bot with `@BotFather`, get your chat id from `@userinfobot`, then in `.env`:

```
TELEGRAM_BOT_TOKEN=123456:ABC...
TELEGRAM_CHAT_ID=123456789
```

**Run manually:** `node scripts/daily-import.js`

**`@hint` routing:** the triage agent defaults to `tasks`, `learning`, and `ideas`. To route elsewhere, prefix the message, for example `@health`, `@project`, `@people`, `@job`, `@goal`, `@area`. The hint is stripped before saving.

**Auto-import (macOS):** see [Auto-run with launchd](#auto-run-with-launchd).

---

### Strava (fitness)

Syncs activities into `wiki/activity/log.md`.

1. Create an app at [strava.com/settings/api](https://www.strava.com/settings/api)
2. Put `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` in `.env`
3. Open the OAuth URL (see older README or Strava docs), copy the `code` into `STRAVA_AUTH_CODE`
4. Run once: `node scripts/import-strava.js` — writes `.strava_token`

---

### NVIDIA NIM (AI)

Used by triage, daily tasks, daily learning, and weekly summary.

1. Key from [build.nvidia.com](https://build.nvidia.com)
2. In `.env`: `NVIDIA_API_KEY=nvapi-...`

---

## Auto-run with launchd

Example plists (placeholders only — **no real keys**):

- `scripts/daily-import.plist.example` — hourly import + triage, runs at login
- `scripts/daily-learning.plist.example` — daily topic at 06:00, runs at login

Copy to `~/Library/LaunchAgents/`, replace every `__PLACEHOLDER__` (repo path, `HOME`, tokens), then `launchctl load` the plist.

If you see “Operation not permitted” for files under `~/Documents`, grant **Full Disk Access** to `/opt/homebrew/bin/node` (or whichever `node` you use in the plist).

Committed copies of real plists under `scripts/*.plist` are **gitignored** because they often embed secrets.

---

## Scripts reference

| Command | What it does |
|---|---|
| `node scripts/setup.js` | First-time setup — wiki + `.env` |
| `./brain.sh` / `node scripts/ui-dashboard.js` | Interactive dashboard |
| `node scripts/daily-import.js` | Telegram → `log.md` + triage |
| `node scripts/daily-tasks.js` | AI summary of today’s log |
| `node scripts/triage-agent.js` | Triage unprocessed log bullets |
| `node scripts/triage-agent.js --notebook <path>` | Triage one note file |
| `node scripts/import-strava.js` | Strava → `activity/log.md` |
| `node scripts/weekly-summary.js` | Triage + Strava + weekly review |
| `node scripts/generate-daily-learning.js` | Append today’s learning topic |

---

## Wiki structure

```
wiki/
├── index.md
├── log.md
├── overview.md
├── inbox.md
├── daily-learning.md
├── projects/
├── goals/
├── interests/
├── ideas/
├── areas/
├── health/
├── learning/
├── jobs/
├── people/
├── activity/
├── tasks/          # main-tasks.md + completed.md (archive)
├── notes/
└── weekly-reviews/
```

Frontmatter convention: `title`, `tags`, `created`, `updated`, optional `status`. Wikilinks: `[[projects/my-project]]`.

---

## Interactive dashboard

- **Today** — today + carry-over + completed; multi-select complete; open a task for 💭 / 📎 notes
- **Notebook** — `wiki/notes/`
- **Weekly review** — generates and shows the current week file
- **Send to log** — append to `log.md` and triage

Top status line: open / done / note counts and today’s learning topic when available.

---

## AI triage

Behavior is defined in `agents/triage-instructions.md`. Daily learning rules live in `agents/learning-agent.md`.

---

## Using with an LLM

Use root `AGENTS.md` as the schema when you paste wiki context into Claude, ChatGPT, etc.

---

## License

MIT
