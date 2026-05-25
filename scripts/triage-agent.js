#!/usr/bin/env node
/**
 * Triage Agent v3.0 (Natural Language Mode)
 *
 * Default (no CLI flags):
 * 1. Reads unprocessed items from wiki/log.md.
 * 2. Uses AI to detect intent (Pending vs. Completed) based on context/grammar.
 * 3. Moves items:
 *    - Pending tasks → tasks/main-tasks.md (- [ ])
 *    - Completed tasks → tasks/completed.md (- [x])
 *    - Others → respective folders.
 *
 * Notebook mode: node triage-agent.js --notebook /abs/path/to/wiki/notes/file.md
 * — classifies the note, prepends a wikilink line under wiki/{category}/, marks triaged in frontmatter.
 */

const fs = require('fs');
const path = require('path');
const { applyRepoEnv } = require('./load-repo-env');
const { prependAfterH2InString } = require('./repo-markdown-helpers');

applyRepoEnv(__dirname);

const WIKI_ROOT = path.join(__dirname, '../wiki');
const LOG_PATH = path.join(WIKI_ROOT, 'log.md');
const NOTES_DIR = path.join(WIKI_ROOT, 'notes');
const AGENTS_DIR = path.join(__dirname, '../agents');
const INSTRUCTIONS_FILE = path.join(AGENTS_DIR, 'triage-instructions.md');
const TRIAGE_RUN_LOG = path.join(__dirname, '..', '.triage-run.log');

const API_KEY = process.env.NVIDIA_API_KEY || '';

function logTriage(msg) {
  try {
    fs.appendFileSync(TRIAGE_RUN_LOG, `[${new Date().toISOString()}] ${msg}\n`);
  } catch (_) {}
}

// Built-in fallback prompt used only if agents/triage-instructions.md is
// missing or unreadable. Keep this in sync with the markdown's HARD RULES.
const FALLBACK_INSTRUCTIONS = `You are a Triage Agent for a Second Brain.
Defaults: pick category from {tasks, learning, ideas, ignore, defer} only.
Use "defer" when you are not confident where something belongs — do not guess.
Overrides: if an item carries [forcedCategory=X], use X exactly.
isCompleted is true only when the text describes a finished action.
Output JSON array only: [{"id":0,"category":"tasks","isCompleted":false,"suggestedFile":"main-tasks"}]`;

function loadTriageInstructions() {
    if (!fs.existsSync(INSTRUCTIONS_FILE)) return FALLBACK_INSTRUCTIONS;
    try {
        const md = fs.readFileSync(INSTRUCTIONS_FILE, 'utf8');
        // We send the markdown body wholesale (minus the opening title line)
        // — the model handles tables and lists fine, and this keeps the file
        // the single source of truth.
        const body = md.replace(/^#\s+.*\n/, '').trim();
        return body || FALLBACK_INSTRUCTIONS;
    } catch (_) {
        return FALLBACK_INSTRUCTIONS;
    }
}

// Directories
const DIRS = {
    learning: path.join(__dirname, '../wiki/learning'),
    ideas: path.join(__dirname, '../wiki/ideas'),
    tasks: path.join(__dirname, '../wiki/tasks'),
    projects: path.join(__dirname, '../wiki/projects'),
    health: path.join(__dirname, '../wiki/health'),
    people: path.join(__dirname, '../wiki/people'),
    resources: path.join(__dirname, '../wiki/resources'),
    companies: path.join(__dirname, '../wiki/companies'),
    jobs: path.join(__dirname, '../wiki/jobs'),
    goals: path.join(__dirname, '../wiki/goals'),
    areas: path.join(__dirname, '../wiki/areas'),
};

// Ensure directories exist
Object.values(DIRS).forEach(dir => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

/** True only when triage has stamped this line (HTML comment). Trailing topic
 * tags like `#resources` or `#jobs` are NOT triage markers — they must not
 * skip a line or captures never reach the model. */
function logLineAlreadyTriaged(trimmed) {
    return /<!--\s*#[\w-]+\s*-->\s*$/.test(trimmed);
}

// Categories the triage agent is allowed to pick on its own. Anything outside
// this set must be opted into explicitly via an `@hint` token in the message.
const DEFAULT_CATEGORIES = new Set(['tasks', 'learning', 'ideas', 'ignore', 'defer']);

// Map of `@hint` tokens (lowercased, singular or plural) to the canonical
// category folder name. Anything here is also an allowed override category.
const CATEGORY_HINTS = {
    task: 'tasks', tasks: 'tasks', todo: 'tasks',
    learn: 'learning', learning: 'learning', study: 'learning',
    idea: 'ideas', ideas: 'ideas',
    project: 'projects', projects: 'projects',
    health: 'health', fitness: 'health',
    person: 'people', people: 'people',
    resource: 'resources', resources: 'resources', ref: 'resources',
    company: 'companies', companies: 'companies', org: 'companies',
    job: 'jobs', jobs: 'jobs',
    goal: 'goals', goals: 'goals',
    area: 'areas', areas: 'areas',
};

function extractCategoryHint(content) {
    // Look for a leading or whitespace-prefixed `@word` token. We only honor
    // the FIRST one to keep semantics obvious.
    const m = content.match(/(?:^|\s)@([A-Za-z]+)\b/);
    if (!m) return { hint: null, cleaned: content };
    const hint = CATEGORY_HINTS[m[1].toLowerCase()];
    if (!hint) return { hint: null, cleaned: content };
    const cleaned = content
        .replace(new RegExp(`(?:^|\\s)@${m[1]}\\b\\s*`), ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return { hint, cleaned };
}

function stripModelFences(text) {
    return text.replace(/```json|```/g, '').trim();
}

function parseModelJsonArray(jsonStr) {
    const cleaned = stripModelFences(jsonStr);
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start !== -1 && end !== -1) {
        try {
            return JSON.parse(cleaned.slice(start, end + 1));
        } catch (_) {}
    }
    const results = [];
    for (const line of cleaned.split('\n')) {
        const t = line.trim();
        if (!t.startsWith('[')) continue;
        try { results.push(...JSON.parse(t)); } catch (_) {}
    }
    if (results.length === 0) throw new Error('No valid JSON found in response');
    return results;
}

async function callNvidia(systemPrompt, userPrompt) {
    const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_KEY}` },
        body: JSON.stringify({
            model: 'meta/llama-3.1-70b-instruct',
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
            ],
            temperature: 0.2,
            max_tokens: 1000,
        }),
    });
    const data = await response.json();
    if (data.error) throw new Error(data.error.message);
    const raw = data.choices[0].message.content;
    return parseModelJsonArray(raw);
}

function splitYamlFrontmatter(raw) {
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
    if (!m) return { front: null, body: raw };
    return { front: m[1], body: m[2] };
}

// Prepend a bullet under `## <date>` so newest items stay at the top of the section.
function prependDatedBullet(filePath, todayHeader, bulletLine) {
    const existing = fs.readFileSync(filePath, 'utf8');
    fs.writeFileSync(filePath, prependAfterH2InString(existing, todayHeader, bulletLine));
}

function markNotebookTriaged(absPath, front, body, category) {
    const updated = new Date().toISOString().split('T')[0];
    let newFront = (front || '').trimEnd();
    if (!/^\s*triaged:/m.test(newFront)) {
        newFront += `\ntriaged: true\ntriage_category: ${category}\nupdated: ${updated}\n`;
    }
    fs.writeFileSync(absPath, `---\n${newFront}\n---\n${body}`);
}

/** Only triage lines like `- [3:04 PM] …` or `- [15:30] …` (clock in brackets).
 * Skips `- [Ingest] …`, `- [WEEKLY] …`, and other non-time bracket prefixes. */
const LOG_TIMED_BULLET_RE = /^-\s*\[\s*\d{1,2}:\d{2}(?:\s*[AP]M)?\s*\]\s+.+/i;

// 1. Extract "Raw" items from log.md
function getUnprocessedItems() {
    if (!fs.existsSync(LOG_PATH)) return [];
    const content = fs.readFileSync(LOG_PATH, 'utf8');

    const lines = content.split('\n');
    const unprocessed = [];
    /** Scan newest lines first so a huge backlog does not re-triage the whole file at once. */
    const MAX_UNPROCESSED = 40;

    for (let i = lines.length - 1; i >= 0 && unprocessed.length < MAX_UNPROCESSED; i--) {
        const trimmed = lines[i].trim();

        // Skip headers, Strava lines, or lines already marked as triaged.
        // (Do NOT skip on arbitrary `#word` inside the message — that was
        // incorrectly blocking hashtags like #ideas in the capture text.)
        if (!trimmed.startsWith('- [') || trimmed.includes('#strava')) continue;
        if (!LOG_TIMED_BULLET_RE.test(trimmed)) continue;
        if (logLineAlreadyTriaged(trimmed)) continue;

        // Extract content: "- [10:00 AM] Content here" -> "Content here"
        const match = trimmed.match(/-\s*\[.*?\]\s*(.*)/);

        if (match && match[1] && match[1].trim() !== '') {
            const raw = match[1].trim();
            const { hint, cleaned } = extractCategoryHint(raw);
            unprocessed.push({
                original: trimmed,
                content: cleaned || raw,
                categoryHint: hint,
            });
        }
    }
    return unprocessed.reverse();
}

// 2. Ask AI to Categorize AND Detect Status (Natural Language)
async function analyzeAndCategorize(items) {
    if (items.length === 0) return [];

    // Each item is presented with its `forcedCategory` if the user attached an
    // `@hint`. The model is told to *use* that category as-is. Otherwise it's
    // restricted to tasks / learning / ideas / ignore / defer.
    const itemListText = items
        .map((i, idx) => {
            const forced = i.categoryHint
                ? ` [forcedCategory=${i.categoryHint}]`
                : '';
            return `${idx}: "${i.content}"${forced}`;
        })
        .join('\n');

    const systemPrompt = loadTriageInstructions();
    const userPrompt = `Analyze these log entries and respond with the JSON array described in the Output Format section. Use the index shown as the \`id\` for each item.\n\n${itemListText}`;

    try {
        const analyzed = await callNvidia(systemPrompt, userPrompt);

        // Without @hint: only {tasks, learning, ideas, ignore, defer}. Anything
        // else from the model is treated as uncertain → defer (do not guess tasks).
        return analyzed.map(a => {
            const item = items[a.id];
            const hint = item?.categoryHint || null;
            if (hint) {
                if (a.category !== hint) {
                    console.log(`↳ override: forcing "${item.content}" to ${hint} (was ${a.category})`);
                }
                return { ...a, category: hint };
            }
            if (!DEFAULT_CATEGORIES.has(a.category)) {
                console.log(`↳ guard: "${item?.content?.slice(0, 60)}" → defer (invalid category "${a.category}" without @hint)`);
                return { ...a, category: 'defer', isCompleted: false, suggestedFile: '' };
            }
            return a;
        });
    } catch (err) {
        console.error('❌ Triage AI Error:', err.message);
        return [];
    }
}

async function analyzeNotebookNote(title, bodyText) {
    // Reuse the same instructions as log triage, but require a single-element
    // array and an extra `excerpt` field. Notebook notes don't have @hints, so
    // they always go through the Defaults path (tasks / learning / ideas /
    // ignore) unless the BODY itself contains a recognized @token.
    const sharedInstructions = loadTriageInstructions();
    const systemPrompt = `${sharedInstructions}

# Notebook-mode addendum

You are triaging ONE notebook capture (not a list of log bullets). Output a JSON array with EXACTLY one object, adding an \`excerpt\` field:

[{"id":0,"category":"tasks","isCompleted":false,"suggestedFile":"main-tasks","excerpt":"<= 100 chars, one line, no newlines"}]

Notebook notes default to {tasks, learning, ideas, ignore, defer} like log items. Use "defer" when unsure. Use an override category only if an explicit @token is present in the body.`;

    const userPrompt = `Title: ${title}\n\nBody:\n${bodyText.slice(0, 4000)}`;

    try {
        return await callNvidia(systemPrompt, userPrompt);
    } catch (err) {
        console.error('❌ Notebook triage AI Error:', err.message);
        return [];
    }
}

async function processNotebookFile(absPath) {
    const resolved = path.resolve(absPath);
    const notesRootResolved = path.resolve(NOTES_DIR);
    const relFromNotes = path.relative(notesRootResolved, resolved);
    if (!relFromNotes || relFromNotes.startsWith('..') || path.isAbsolute(relFromNotes)) {
        console.error('Notebook triage: path must be under wiki/notes/');
        return;
    }
    const norm = `notes/${relFromNotes.split(path.sep).join('/')}`.replace(/\/+/g, '/');

    if (!API_KEY) {
        console.log('❌ No NVIDIA API Key found.');
        logTriage('notebook triage: missing NVIDIA_API_KEY');
        return;
    }
    if (!fs.existsSync(resolved)) return;

    const raw = fs.readFileSync(resolved, 'utf8');
    const { front, body } = splitYamlFrontmatter(raw);
    if (front && /^\s*triaged:\s*true/im.test(front)) {
        console.log('✨ Notebook already triaged.');
        return;
    }

    const titleMatch = (front || '').match(/title:\s*"(.*)"/) || (front || '').match(/title:\s*'(.*)'/);
    const title = titleMatch ? titleMatch[1] : path.basename(resolved, '.md');
    const bodySnippet = body.trim().slice(0, 4000);

    const analyzed = await analyzeNotebookNote(title, bodySnippet);
    if (!analyzed || analyzed.length === 0) {
        console.log('❌ Notebook triage: AI returned nothing.');
        return;
    }

    const item = { ...analyzed[0] };
    if (typeof item.id !== 'number') item.id = 0;

    if (item.category === 'ignore') {
        if (front != null) markNotebookTriaged(resolved, front, body, 'ignore');
        console.log('✨ Notebook triaged as ignore.');
        return;
    }

    if (item.category === 'defer') {
        if (front != null) markNotebookTriaged(resolved, front, body, 'defer');
        console.log('⏸ Notebook deferred (unsure) — not linked to any wiki folder.');
        return;
    }

    const targetDir = DIRS[item.category];
    if (!targetDir) {
        console.log('❌ Notebook triage: bad category', item.category);
        return;
    }

    let fileName = item.suggestedFile || 'misc';
    if (item.category === 'tasks') {
        fileName = item.isCompleted ? 'completed' : 'main-tasks';
    } else {
        fileName = fileName.replace(/\s+/g, '-').toLowerCase().replace(/[^a-z0-9-]/g, '');
        if (!fileName) fileName = 'misc';
    }

    const filePath = path.join(targetDir, `${fileName}.md`);
    if (!fs.existsSync(filePath)) {
        const pageTitle = fileName.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
        fs.writeFileSync(filePath, `---\ntitle: "${pageTitle}"\ntags: [${item.category}]\ncreated: ${new Date().toISOString().split('T')[0]}\n---\n\n# ${pageTitle}\n\n`);
    }

    const checkbox = item.isCompleted ? '[x]' : '[ ]';
    const statusTag = item.isCompleted ? ' _(Completed)_ ' : '';
    const todayHeader = `## ${new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}`;
    const link = norm.replace(/\.md$/, '');
    const excerptRaw = item.excerpt || body.split('\n').find(l => l.trim()) || title;
    const excerpt = String(excerptRaw).replace(/\s+/g, ' ').trim().slice(0, 120);
    const entryLine = `[[${link}]] — ${excerpt}`;
    const bullet = `- ${checkbox} [${new Date().toLocaleDateString()}] ${entryLine}${statusTag}`;

    const fileContent = fs.readFileSync(filePath, 'utf8');
    if (!fileContent.includes(entryLine)) {
        prependDatedBullet(filePath, todayHeader, bullet);
        console.log(`✅ Notebook linked → ${item.category}/${fileName}.md`);
    } else {
        console.log('✨ Notebook entry already in target file.');
    }

    if (front != null) markNotebookTriaged(resolved, front, body, item.category);
}

// 3. Move Items
async function moveItems(analyzed, items) {
    if (!fs.existsSync(LOG_PATH)) return;
    let content = fs.readFileSync(LOG_PATH, 'utf8');
    let changes = 0;

    for (const item of analyzed) {
        if (item.category === 'ignore') {
            const originalItem = items[item.id];
            if (!originalItem) continue;
            const taggedLine = `${originalItem.original} <!-- #ignore -->`;
            if (!content.includes(taggedLine)) {
                content = content.replace(originalItem.original, taggedLine);
                changes++;
            }
            continue;
        }

        const originalItem = items[item.id];
        if (!originalItem) continue;

        // Uncertain — do not write to any wiki file; only stamp log so we do not
        // re-send the same line to the model every run.
        if (item.category === 'defer') {
            const taggedLine = `${originalItem.original} <!-- #defer -->`;
            if (!content.includes(taggedLine)) {
                content = content.replace(originalItem.original, taggedLine);
                changes++;
            }
            console.log(`⏸ Deferred (unsure): "${originalItem.content.slice(0, 70)}${originalItem.content.length > 70 ? '…' : ''}"`);
            continue;
        }

        const targetDir = DIRS[item.category];
        if (!targetDir) continue;

        // Find original item by ID or content match
        // Note: The AI returns the ID we sent (0, 1, 2...)

        // Determine file name
        let fileName = item.suggestedFile || 'misc';

        if (item.category === 'tasks') {
            if (item.isCompleted) {
                fileName = 'completed';
            } else {
                fileName = 'main-tasks';
            }
        } else {
            fileName = fileName.replace(/\s+/g, '-').toLowerCase().replace(/[^a-z0-9-]/g, '');
            if (!fileName) fileName = 'misc';
        }

        const filePath = path.join(targetDir, `${fileName}.md`);

        // Create file if not exists
        if (!fs.existsSync(filePath)) {
            const title = fileName.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
            fs.writeFileSync(filePath, `---\ntitle: "${title}"\ntags: [${item.category}]\ncreated: ${new Date().toISOString().split('T')[0]}\n---\n\n# ${title}\n\n`);
        }

        // Format the entry with Date Header
        const checkbox = item.isCompleted ? '[x]' : '[ ]';
        const statusTag = item.isCompleted ? ' _(Completed)_ ' : '';
        const todayHeader = `## ${new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}`;
        const bullet = `- ${checkbox} [${new Date().toLocaleDateString()}] ${originalItem.content}${statusTag}`;

        const fileContent = fs.readFileSync(filePath, 'utf8');
        if (!fileContent.includes(originalItem.content)) {
            prependDatedBullet(filePath, todayHeader, bullet);
        }

        // Mark as processed in log.md — keep the human-visible line unchanged
        // and append an HTML comment so Obsidian still shows the full capture.
        // (Legacy lines may still end with ` #category` from older triage; only
        // `<!-- #category -->` is used to detect already-triaged lines now.)
        const taggedLine = `${originalItem.original} <!-- #${item.category} -->`;
        content = content.replace(originalItem.original, taggedLine);

        changes++;
        const statusText = item.isCompleted ? '(Done!)' : '';
        console.log(`✅ Moved "${originalItem.content}" → ${item.category}/${fileName}.md ${statusText}`);
    }

    if (changes > 0) {
        fs.writeFileSync(LOG_PATH, content);
        console.log(`\n🎉 Triage complete. ${changes} items sorted.`);
    } else {
        console.log("✨ No items needed sorting.");
    }
}

// Main — default: log.md triage (unchanged). With --notebook <path>: triage one notes/ file.
async function main() {
    const argv = process.argv.slice(2);
    const nb = argv.indexOf('--notebook');
    if (nb !== -1 && argv[nb + 1]) {
        logTriage(`notebook triage: ${argv[nb + 1]}`);
        await processNotebookFile(path.resolve(argv[nb + 1]));
        return;
    }

    console.log('🧠 Starting Triage Agent (Natural Language Mode)...\n');
    logTriage('log triage start');

    if (!API_KEY) {
        const msg = 'No NVIDIA_API_KEY (set in shell or repo .env)';
        console.log(`❌ ${msg}`);
        logTriage(`ERROR: ${msg}`);
        return;
    }

    const items = getUnprocessedItems();

    if (items.length === 0) {
        console.log('✨ No unprocessed items found in log.md');
        logTriage('no unprocessed log lines');
        return;
    }

    console.log(`Found ${items.length} unprocessed items. Analyzing context...`);
    logTriage(`processing ${items.length} item(s)`);

    const analyzed = await analyzeAndCategorize(items);

    if (analyzed && analyzed.length > 0) {
        await moveItems(analyzed, items);
        logTriage('moveItems finished');
    } else {
        console.log('❌ AI returned no valid categories.');
        logTriage('ERROR: AI returned no valid categories');
    }
}

main().catch(err => {
    logTriage(`FATAL: ${err.stack || err.message || err}`);
    console.error(err);
    process.exit(1);
});
