#!/usr/bin/env node
/**
 * Triage Agent v3.0 (Natural Language Mode)
 * 
 * 1. Reads unprocessed items from wiki/log.md.
 * 2. Uses AI to detect intent (Pending vs. Completed) based on context/grammar.
 * 3. Moves items:
 *    - Pending tasks → tasks/main-tasks.md (- [ ])
 *    - Completed tasks → tasks/completed.md (- [x])
 *    - Others → respective folders.
 */

const fs = require('fs');
const path = require('path');

const LOG_PATH = path.join(__dirname, '../wiki/log.md');
const API_KEY = process.env.NVIDIA_API_KEY || '';

// Directories
const DIRS = {
    learning: path.join(__dirname, '../wiki/learning'),
    ideas: path.join(__dirname, '../wiki/ideas'),
    tasks: path.join(__dirname, '../wiki/tasks'),
    projects: path.join(__dirname, '../wiki/projects'),
    health: path.join(__dirname, '../wiki/health'),
    people: path.join(__dirname, '../wiki/people'),
    resources: path.join(__dirname, '../wiki/resources'),
    companies: path.join(__dirname, '../wiki/companies')
};

// Ensure directories exist
Object.values(DIRS).forEach(dir => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// 1. Extract "Raw" items from log.md
function getUnprocessedItems() {
    if (!fs.existsSync(LOG_PATH)) return [];
    const content = fs.readFileSync(LOG_PATH, 'utf8');
    
    const lines = content.split('\n');
    const recentLines = lines.slice(-50); 
    
    const unprocessed = [];
    recentLines.forEach((line, index) => {
        const trimmed = line.trim();
        
        // Skip headers, strava, or already tagged items
        if (!trimmed.startsWith('- [') || trimmed.includes('#strava') || trimmed.match(/#\w+/)) {
            return;
        }

        // Extract content: "- [10:00 AM] Content here" -> "Content here"
        const match = trimmed.match(/-\s*\[.*?\]\s*(.*)/);
        
        if (match && match[1] && match[1].trim() !== '') {
            unprocessed.push({
                original: trimmed,
                content: match[1].trim(),
                lineIndex: lines.length - 50 + index
            });
        }
    });
    return unprocessed;
}

// 2. Ask AI to Categorize AND Detect Status (Natural Language)
async function analyzeAndCategorize(items) {
    if (items.length === 0) return [];

    const itemListText = items.map((i, idx) => `${idx}: "${i.content}"`).join('\n');

    const systemPrompt = `You are a Triage Agent for a Second Brain. 
Analyze these log entries and output JSON.

Rules for Status (isCompleted):
- If the text implies the action is FINISHED (e.g., "bought milk", "ran 5k", "finished report", "called mom"), set isCompleted: true.
- If the text implies a FUTURE action or NEED (e.g., "buy milk", "need to run", "will call mom"), set isCompleted: false.
- Default to FALSE if ambiguous.

Categories:
- 'tasks': Actionable to-dos (buy, call, email, finish).
- 'learning': Facts, study, research.
- 'ideas': Raw concepts, "what if".
- 'projects': Items related to long-term goals (pesticide, lab).
- 'health': Fitness, diet, feelings.
- 'people': Notes about specific people.
- 'resources': Reference material, protocols.
- 'companies': Notes about organizations.
- 'ignore': Chatter, greetings, nonsense.

Output JSON ONLY.
Format: [{"id": 0, "category": "tasks", "isCompleted": true, "suggestedFile": "main-tasks"}]`;

    const userPrompt = `Analyze these:\n${itemListText}`;

    try {
        const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_KEY}` },
            body: JSON.stringify({
                model: "meta/llama-3.1-70b-instruct",
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: userPrompt }
                ],
                temperature: 0.2,
                max_tokens: 1000
            })
        });
        const data = await response.json();
        if (data.error) throw new Error(data.error.message);
        
        let jsonStr = data.choices[0].message.content;
        jsonStr = jsonStr.replace(/```json|```/g, '').trim();
        
        return JSON.parse(jsonStr);
    } catch (err) {
        console.error("❌ Triage AI Error:", err.message);
        return [];
    }
}

// 3. Move Items
async function moveItems(analyzed) {
    if (!fs.existsSync(LOG_PATH)) return;
    let content = fs.readFileSync(LOG_PATH, 'utf8');
    let changes = 0;

    for (const item of analyzed) {
        if (item.category === 'ignore') continue;

        const targetDir = DIRS[item.category];
        if (!targetDir) continue;

        // Find original item by ID or content match
        // Note: The AI returns the ID we sent (0, 1, 2...)
        const originalItem = items[item.id];
        if (!originalItem) continue;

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

        // Format the entry
        const checkbox = item.isCompleted ? '[x]' : '[ ]';
        const statusTag = item.isCompleted ? ' _(Completed)_ ' : '';
        const entry = `- ${checkbox} [${new Date().toLocaleDateString()}] ${originalItem.content}${statusTag}\n`;
        
        fs.appendFileSync(filePath, entry);

        // Mark as processed in log.md
        const taggedLine = `${originalItem.original} #${item.category}`;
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

// Main
async function main() {
    console.log("🧠 Starting Triage Agent (Natural Language Mode)...\n");
    
    if (!API_KEY) {
        console.log("❌ No NVIDIA API Key found.");
        return;
    }

    const items = getUnprocessedItems();
    // Store globally for lookup
    global.items = items; 

    if (items.length === 0) {
        console.log("✨ No unprocessed items found in log.md");
        return;
    }

    console.log(`Found ${items.length} unprocessed items. Analyzing context...`);
    
    const analyzed = await analyzeAndCategorize(items);
    
    if (analyzed && analyzed.length > 0) {
        await moveItems(analyzed);
    } else {
        console.log("❌ AI returned no valid categories.");
    }
}

// Global reference for lookup
let items = [];

main();