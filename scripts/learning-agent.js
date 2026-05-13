#!/usr/bin/env node
/**
 * Learning Agent - Analyzes your wiki and suggests what you should learn today
 * Uses LLM to identify knowledge gaps and learning opportunities
 */

const fs = require('fs');
const path = require('path');
const { applyRepoEnv } = require('./load-repo-env');

applyRepoEnv(__dirname);

const WIKI_DIR = path.join(__dirname, '../wiki');
const AGENTS_DIR = path.join(__dirname, '../agents');
const API_KEY = process.env.NVIDIA_API_KEY || '';

function loadAgentInstructions() {
  const instructionFile = path.join(AGENTS_DIR, 'learning-agent.md');
  if (!fs.existsSync(instructionFile)) {
    return null; // Use hardcoded default
  }

  const content = fs.readFileSync(instructionFile, 'utf8');

  // Grab everything from "## <Name>" up to the next "## " (or EOF). Trailing
  // parenthetical qualifiers in the heading (e.g. "## Constraints (HARD RULES)")
  // are tolerated.
  const grab = (name) => {
    const re = new RegExp(`##\\s+${name}\\b[^\\n]*\\n([\\s\\S]*?)(?=\\n##\\s|$)`, 'i');
    const m = content.match(re);
    return m ? m[1].trim() : '';
  };

  return {
    behavior:     grab('Behavior'),
    constraints:  grab('Constraints'),
    outputFormat: grab('Output Format'),
    examples:     grab('Examples'),
  };
}

function scanWiki() {
  const folders = ['projects', 'learning', 'interests', 'ideas', 'goals', 'inbox', 'health', 'biology'];
  const data = { projects: [], learning: [], interests: [], ideas: [], goals: [], inbox: [], health: [], biology: [] };
  
  folders.forEach(folder => {
    const folderPath = path.join(WIKI_DIR, folder);
    if (!fs.existsSync(folderPath)) return;
    
    fs.readdirSync(folderPath)
      .filter(f => f.endsWith('.md'))
      .forEach(file => {
        const filePath = path.join(folderPath, file);
        const content = fs.readFileSync(filePath, 'utf8');
        const todos = (content.match(/- \[ \] .*/g) || []).map(t => t.replace('- [ ] ', '').trim());
        const completed = (content.match(/- \[x\] .*/g) || []).length;
        
        data[folder].push({
          file: file.replace('.md', ''),
          path: filePath,
          content: content.slice(0, 1500),
          todos,
          completed
        });
      });
  });
  
  return data;
}

function buildAlreadyCovered() {
  // Returns a deduped, cleaned list of concrete learning topics found in
  // wiki/learning/. We deliberately skip "category-bucket" headings (e.g. the
  // file's own H1 title, generic words like "Biology" or "ML / AI") and date
  // section headings — otherwise the model would refuse to suggest *anything*
  // in those broad domains.
  const learningDir = path.join(WIKI_DIR, 'learning');
  if (!fs.existsSync(learningDir)) return [];

  const items = new Set();

  const clean = (s) => {
    if (!s) return '';
    return String(s)
      .replace(/^\s*-\s*\[[ xX]\]\s*/, '')
      .replace(/\[\d{1,2}\/\d{1,2}\/\d{2,4}\]/g, '')
      .replace(/_\(Moved from log\.md\)_/gi, '')
      .replace(/\*\*/g, '')
      .replace(/^#+\s*/, '')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const DAYS = /^(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?/i;
  const isDateish = (s) =>
    DAYS.test(s) ||
    /^\d{4}-\d{2}-\d{2}$/.test(s) ||
    /^(january|february|march|april|may|june|july|august|september|october|november|december)\b/i.test(s);

  // A "real topic" must look like a phrase, not a category label.
  const isRealTopic = (s) => {
    if (!s) return false;
    if (s.length < 4 || s.length > 200) return false;
    if (isDateish(s)) return false;
    const wc = s.split(/\s+/).length;
    return wc >= 2; // single-word entries are almost always bucket labels
  };

  fs.readdirSync(learningDir)
    .filter(f => f.endsWith('.md'))
    .forEach(file => {
      const filePath = path.join(learningDir, file);
      const content = fs.readFileSync(filePath, 'utf8');
      const body = content.replace(/^---[\s\S]*?---\s*/m, '');

      // The first H1 is the file's own title — that's a category, skip it.
      let h1Seen = false;

      body.split('\n').forEach(line => {
        const trimmed = line.trim();
        if (!trimmed) return;

        if (/^#\s+/.test(trimmed)) {
          if (!h1Seen) { h1Seen = true; return; }
          const text = clean(trimmed);
          if (isRealTopic(text)) items.add(text);
          return;
        }
        if (/^#{2,6}\s+/.test(trimmed)) {
          const text = clean(trimmed);
          if (isRealTopic(text)) items.add(text);
          return;
        }
        if (/^- \[[ xX]\]/.test(trimmed)) {
          const text = clean(trimmed);
          if (text.toLowerCase() === 'undefined') return;
          if (isRealTopic(text)) items.add(text);
        }
      });
    });

  return [...items];
}

function buildContext(data) {
  return Object.entries(data)
    .filter(([_, items]) => items.length > 0)
    .map(([folder, items]) => {
      const summaries = items.slice(0, 3).map(item => {
        const todoStr = item.todos.length > 0 ? `Pending: ${item.todos.slice(0, 2).join('; ')}` : '';
        return `- ${item.file}${todoStr ? ` (${todoStr})` : ''}`;
      });
      return `${folder.toUpperCase()}:\n${summaries.join('\n')}`;
    })
    .join('\n\n');
}

async function suggestLearning(data) {
  if (!API_KEY) {
    // Fallback without LLM
    const allTodos = [];
    Object.values(data).forEach(items => {
      items.forEach(item => {
        item.todos.forEach(todo => {
          allTodos.push({ file: item.file, todo });
        });
      });
    });
    
    if (allTodos.length > 0) {
      const selected = allTodos[Math.floor(Math.random() * allTodos.length)];
      return {
        topic: selected.todo.length > 80 ? selected.todo.slice(0, 77) + '...' : selected.todo,
        description: `From ${selected.file} - you have ${allTodos.length} pending tasks`
      };
    }
    
    return {
      topic: 'Review your wiki for learning opportunities',
      description: 'Add projects, goals, or ideas to get personalized suggestions'
    };
  }
  
  const instructions = loadAgentInstructions();
  const context = buildContext(data);
  const alreadyCovered = buildAlreadyCovered();

  const behavior = instructions?.behavior || 'Be specific and actionable across any domain';
  const outputFormat = instructions?.outputFormat || 'Output only the topic name';
  const examples = instructions?.examples || '';
  const constraints = instructions?.constraints || 'Do not repeat any topic that already exists in the learning folder.';

  const systemPrompt = `You are a learning advisor. ${behavior}\n\nConstraints (HARD RULES):\n${constraints}\n\nFollow this output format: ${outputFormat}`;

  const avoidBlock = alreadyCovered.length
    ? `ALREADY COVERED (do NOT suggest any of these, or paraphrases of them):\n${alreadyCovered.map(s => `- ${s}`).join('\n')}\n`
    : '';

  const userPrompt = `Analyze this person's wiki and suggest ONE specific, actionable learning topic.

Wiki context:
${context}

${avoidBlock}
${examples ? 'Examples of good outputs:\n' + examples : ''}

Output only the topic name (no prefix, no explanation). It MUST be new — not on the ALREADY COVERED list above:`;

  try {
    const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'meta/llama-3.1-70b-instruct',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        max_tokens: 60,
        temperature: 0.7
      })
    });
    
    const result = await response.json();
    let content = result.choices?.[0]?.message?.content || '';
    content = content.trim().replace(/^(TOPIC:|Topic:|topic:|\*\*)\s*/i, '').trim();
    
    return {
      topic: content.slice(0, 100) || 'Explore your learning folder',
      description: 'Suggested based on your wiki and agent instructions',
      raw: content
    };
  } catch (e) {
    console.error('LLM failed, using fallback:', e.message);
    return {
      topic: 'Check your pending tasks',
      description: 'LLM unavailable - review your wiki manually'
    };
  }
}

function getTodayKey() {
  return new Date().toISOString().split('T')[0];
}

function getTodayStr() {
  return new Date().toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });
}

function shouldRegenerate() {
  const dailyFile = path.join(WIKI_DIR, 'daily-learning.md');
  if (!fs.existsSync(dailyFile)) return true;

  const content = fs.readFileSync(dailyFile, 'utf8');
  const todayStr = getTodayStr();

  // The file accumulates history. We regenerate only if today's date marker
  // isn't already present anywhere. The marker is `**<weekday>, <Month> <D>, <YYYY>**`
  // emitted next to each "## Today's Topic:" / "## Topic:" entry.
  const marker = new RegExp(`\\*\\*${todayStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\*\\*`);
  return !marker.test(content);
}

function buildFile(existing, suggestion, todayStr, todayKey) {
  // Frontmatter: keep original `created`, bump `updated`.
  let createdDate = todayKey;
  if (existing) {
    const cm = existing.match(/created:\s*(\d{4}-\d{2}-\d{2})/);
    if (cm) createdDate = cm[1];
  }

  const frontmatter =
    `---\n` +
    `title: "Daily Learning"\n` +
    `tags: [learning, daily]\n` +
    `created: ${createdDate}\n` +
    `updated: ${todayKey}\n` +
    `---\n\n` +
    `# Daily Learning\n\n` +
    `*Appended daily by the learning agent. Newest entries on top; history preserved below.*\n\n`;

  const todayBlock =
    `## Today's Topic: ${suggestion.topic}\n` +
    `**${todayStr}**\n\n` +
    `${suggestion.description}\n\n` +
    `---\n`;

  // Pull the pre-existing history (everything after the file's `# Daily Learning`
  // heading), or, for legacy files that used a dated H1, convert that single
  // entry into a history block.
  let history = '';
  if (existing) {
    let body = existing.replace(/^---[\s\S]*?---\s*/m, '');

    // Strip a leading "# Daily Learning" + the friendly tagline if present.
    body = body.replace(/^#\s+Daily Learning\s*\n+/m, '');
    body = body.replace(/^\*Appended daily.*?\*\s*\n+/m, '');

    // Legacy form: "# Tuesday, May 12, 2026\n\n## Today's Topic: Foo\n\n<desc>"
    // → fold the H1 date into a **bold** marker next to the Topic line.
    body = body.replace(
      /^#\s+([A-Z][a-z]+,\s+[A-Z][a-z]+\s+\d{1,2},\s+\d{4})\s*\n+(##\s+(?:Today's\s+)?Topic:[^\n]*)/m,
      '$2\n**$1**'
    );

    // Demote any previous "## Today's Topic:" so the UI's regex always grabs
    // the newest one we're about to prepend.
    body = body.replace(/##\s+Today's\s+Topic:/g, '## Topic:');

    history = body.trim();
    if (history) history = '\n' + history + '\n';
  }

  return frontmatter + todayBlock + history;
}

async function main() {
  if (!shouldRegenerate()) {
    console.log('Today\'s topic already generated.');
    return;
  }

  const data = scanWiki();
  const suggestion = await suggestLearning(data);

  const todayKey = getTodayKey();
  const todayStr = getTodayStr();

  const filePath = path.join(WIKI_DIR, 'daily-learning.md');
  const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
  const content = buildFile(existing, suggestion, todayStr, todayKey);

  fs.writeFileSync(filePath, content);
  console.log(`Generated: ${suggestion.topic}`);
  if (suggestion.raw) console.log('Full suggestion:', suggestion.raw);
}

main();
