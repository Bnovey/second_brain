# AGENTS.md — Second Brain LLM Wiki

This file is the schema that tells you (the LLM agent) how this knowledge base is structured, what conventions to follow, and what workflows to use. Read it in full before doing any work on the wiki.

## Purpose

This is a personal "second brain" — a structured, interlinked collection of markdown files that captures ideas, tasks, projects, goals, interests, health, learning, and anything else worth remembering. You (the LLM) own the writing and maintenance. The human curates, directs, and asks questions.

## Directory Structure

```
second-brain/
├── AGENTS.md # This file — schema and instructions
├── wiki/ # The knowledge base (you maintain this)
│ ├── index.md # Catalog of all pages with one-line summaries
│ ├── log.md # Chronological append-only activity log
│ ├── overview.md # Dashboard / high-level snapshot
│ ├── inbox.md # Quick capture / unsorted items (triage later)
│ ├── projects/ # Active projects with status, tasks, notes
│ ├── areas/ # Areas of ongoing responsibility (finance, home, etc.)
│ ├── interests/ # Topics of interest, hobby deep-dives
│ ├── ideas/ # Raw ideas — no filter, just capture
│ ├── goals/ # Short-term and long-term goals
│ ├── health/ # Health tracking, fitness, nutrition, mental health
│ ├── learning/ # Things to learn, courses, books, skills
│ ├── jobs/ # Employment, internships, and work roles
│ └── people/ # Key people notes (network, relationships)
├── raw/ # Source documents (articles, clips, notes) — read-only
└── templates/ # Page templates for the LLM to use
```

## Page Conventions

Every wiki page must have:

1. **YAML frontmatter** with at minimum `title`, `tags`, `created`, `updated`
2. **Headings** using `##` for sections, `###` for subsections
3. **Wikilinks** in `[[page-name]]` format for cross-references
4. **Status indicators** where applicable: `🟢 active`, `🟡 stalled`, `🔴 done/archived`, `💡 idea`

```yaml
---
title: "Page Title"
tags: [tag1, tag2]
created: YYYY-MM-DD
updated: YYYY-MM-DD
status: active
---
```

## Link Syntax

Use double-bracket wikilinks: `[[projects/my-project]]` or `[[interests/hiking]]`. These work with Obsidian.

Always include the relative path from `wiki/`. For the index and log, use `[[index]]` and `[[log]]`.

## Operations

### 1. Ingest

When the human gives you new information (an article link, a thought dump, a decision, an idea):

1. Read/understand the source
2. Discuss key takeaways with the human briefly
3. Create or update relevant wiki pages
4. Update [[index]] with new or changed pages
5. Append an entry to [[log]] using format: `## [YYYY-MM-DD] ingest | Description`
6. Cross-reference: update other pages that relate to this new information
7. Note any contradictions with existing claims

### 2. Query

When the human asks a question:

1. Read [[index]] to find relevant pages
2. Read those pages in full
3. Synthesize an answer with citations (link to pages)
4. Offer to file the answer as a new page if it's valuable enough

### 3. Triage (Inbox Processing)

Periodically process [[inbox]]:

1. Read each inbox item
2. Discuss with human: is this an idea, a project, a task, reference material?
3. Move it to the right place (create a page, update an existing page, or delete)
4. Remove from inbox or mark as processed

### 4. Lint / Health Check

On request, audit the wiki:

- **Orphans**: pages with no inbound links
- **Missing pages**: concepts mentioned but lacking their own page
- **Stale pages**: pages not updated in 30+ days that should be reviewed
- **Broken links**: wikilinks pointing to nonexistent pages
- **Duplicate content**: same info across multiple pages
- **Suggestions**: new pages, better organization, cross-references to add

### 5. Weekly Review

On request, generate a weekly review:

1. Scan recent [[log]] entries
2. Check [[projects]] for status updates
3. Check [[goals]] progress
4. Check [[inbox]] for unprocessed items
5. Write a summary to [[wiki/weekly-reviews/YYYY-W##.md]]

## Tone and Style

- Conversational but organized
- Use the human's own words where possible (don't over-formalize)
- Bullet points preferred over dense paragraphs
- **Bold** for emphasis, not ALL CAPS
- When uncertain about categorization, ask — don't guess

## Entity Types

When you encounter these, create or update pages:

| Type | Directory | Page Pattern |
|------|-----------|-------------|
| Project | `projects/` | Goal, tasks, status, notes, timeline |
| Area | `areas/` | Ongoing responsibility, recurring tasks |
| Interest | `interests/` | What fascinates you, resources, exploration |
| Idea | `ideas/` | Raw concept, potential value, next steps |
| Goal | `goals/` | Target, timeframe, progress markers |
| Learning | `learning/` | Topic, resources, progress, notes |
| Job | `jobs/` | Employment, internship, role details, tasks |
| Person | `people/` | Relationship, context, last contact |
| Health | `health/` | Metric tracking, observations, goals |

## Special Files

- [[index]] — Always updated on ingest. Read first for queries.
- [[log]] — Append-only. `## [YYYY-MM-DD] type | Description` format.
- [[overview]] — Human-readable dashboard. Update weekly or when major changes happen.
- [[inbox]] — Quick capture. Triage periodically.

## Git

The wiki is a git repo. Commit changes after sessions with meaningful messages. Use format: `[ingest|query|lint|triage] Brief description`.