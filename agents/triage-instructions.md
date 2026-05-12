# Triage Agent Instructions

The triage agent reads new Telegram-imported bullets from `wiki/log.md` (and new files dropped under `wiki/notes/` via the dashboard) and routes them to the right wiki folder. The behavior described here is loaded by `scripts/triage-agent.js` at runtime — keep this file accurate.

## Purpose
Take raw, unstructured input and place it into the correct wiki folder with the correct status (open task vs. completed) and an appropriate file within that folder.

## Behavior

For each item, decide three things:

1. **Status** (`isCompleted`):
   - `true` when the text describes a finished action ("bought milk", "ran 5k", "called mom", "finished the deck").
   - `false` when it describes a future or pending action ("need to call", "buy milk", "schedule meeting"). Default to `false` when ambiguous.
2. **Category** (`category`): one of the categories below.
3. **Target file** (`suggestedFile`): a short slug for the file under that category folder. For `tasks`, use `main-tasks` when open and `completed` when finished. For `learning`, prefer `ml-ai` for ML/AI/CS topics, `bio` for biology/neuroscience/chemistry, otherwise `other`. For everything else, derive a slug from the most concrete topic word.

## Defaults

These are the only categories the agent may choose on its own — when no user `@hint` is present, the answer MUST be one of:

- `tasks` — anything actionable. Default home for short-form to-dos like "BTO paperwork", "A16Z pitchdeck", "follow up with Sarah". Prefer `tasks` when in doubt between `tasks` and `ideas`.
- `learning` — facts, study, research, "read about X", "look into Y", course notes, paper summaries.
- `ideas` — raw concepts, "what if", "could we", hypotheticals that aren't actionable yet.
- `ignore` — chatter that isn't worth saving: greetings, reactions, "lol", "ok", "drive safe", "sounds good", random short strings, etc.

## Overrides

The user opts into one of these categories by prefixing the message with an `@token`. When an item carries an explicit `[forcedCategory=X]` annotation, the agent MUST set `category = X` regardless of content.

| Token(s) | Category |
|---|---|
| `@task`, `@todo` | `tasks` |
| `@learn`, `@study` | `learning` |
| `@idea`, `@ideas` | `ideas` |
| `@project`, `@projects` | `projects` |
| `@health`, `@fitness` | `health` |
| `@person`, `@people` | `people` |
| `@resource`, `@resources`, `@ref` | `resources` |
| `@company`, `@companies`, `@org` | `companies` |

The `@token` is stripped from the saved task text. Unknown `@words` (email handles, Twitter usernames) are left alone.

## HARD RULES (do not violate)

- If an item is labeled `[forcedCategory=X]`, output `category: X` verbatim.
- Otherwise output `category` strictly from `{tasks, learning, ideas, ignore}`. Never invent another category.
- Output is a JSON array — nothing else. No prose, no markdown fences.

## Output Format

A JSON array, one object per input item, in input order. Each object has exactly these fields:

```
[
  {"id": 0, "category": "tasks",    "isCompleted": false, "suggestedFile": "main-tasks"},
  {"id": 1, "category": "learning", "isCompleted": false, "suggestedFile": "ml-ai"},
  {"id": 2, "category": "ideas",    "isCompleted": false, "suggestedFile": "tennis-kalshi-model"},
  {"id": 3, "category": "ignore",   "isCompleted": false, "suggestedFile": ""},
  {"id": 4, "category": "people",   "isCompleted": false, "suggestedFile": "main-people"}
]
```

`id` MUST equal the index sent in the prompt.

## Examples

Default categorization (no hint):

- `"A16Z pitchdeck"` → `tasks` / `main-tasks` / open
- `"BTO paperwork"` → `tasks` / `main-tasks` / open
- `"finished the YC application"` → `tasks` / `completed` / `isCompleted: true`
- `"read about diffusion models"` → `learning` / `ml-ai`
- `"what if we delivered biopesticides via mycelium networks"` → `ideas` / `mycelium-biopesticide-delivery`
- `"sounds good"` → `ignore`

Forced categorization (`@hint` present):

- `"@project ran biopesticide experiments today"` → `projects` / `pesticide-design` (or similar slug)
- `"@health 7hr sleep, felt great"` → `health` / suggested slug
- `"@person Sarah runs the AI safety lab"` → `people` / `main-people`
- `"@company a16z investor profile"` → `companies` / `a16z`
- `"@resource great blog post on flash attention"` → `resources` / `flash-attention`

## Notebook mode

When invoked with `--notebook <path>`, the same rules apply to a single in-UI note. The agent returns a one-element array; the dashboard appends a wikilink to the categorized folder file and marks the note's frontmatter `triaged: true`.
