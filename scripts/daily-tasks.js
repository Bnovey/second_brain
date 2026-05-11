#!/usr/bin/env node
/**
 * Daily Tasks Agent (NVIDIA NIM Version)
 * 
 * 1. Reads TODAY'S entries from wiki/log.md
 * 2. Sends them to NVIDIA Llama 3.1.
 * 3. Prints a clean "To-Do" list for today.
 */

const fs = require('fs');
const path = require('path');

const LOG_PATH = path.join(__dirname, '../wiki/log.md');
const API_KEY = process.env.NVIDIA_API_KEY || ''; 

// 1. Get Today's Date String
const today = new Date();
const dateOptions = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
const todayHeader = today.toLocaleDateString('en-US', dateOptions);

// 2. Read Log File
if (!fs.existsSync(LOG_PATH)) {
    console.log("❌ No log file found. Run your import first!");
    process.exit(1);
}

const content = fs.readFileSync(LOG_PATH, 'utf8');

// 3. Extract TODAY's Section Only
const regex = new RegExp(`## ${todayHeader}\\n\\n([\\s\\S]*?)(?=\\n## |$)`);
const match = content.match(regex);

let todaysRawLogs = "";
if (match && match[1]) {
    todaysRawLogs = match[1].trim();
}

if (!todaysRawLogs) {
    console.log(`🎉 No entries found for ${todayHeader}. You're clear!`);
    process.exit(0);
}

// 4. Construct the Prompt
const systemPrompt = `You are a helpful Second Brain assistant. 
Your job is to read raw log entries from a user's day and extract a concise, actionable "To-Do" list.
- Ignore passive notes (e.g., "read article", "idea: x").
- Extract actionable tasks (e.g., "buy milk", "email professor", "run 5k").
- If a task is already marked done (e.g., "ran 5k"), list it under "✅ Completed".
- Group tasks by context if possible (e.g., Errands, Work, Health).
- Be brief and use Markdown formatting.`;

const userPrompt = `Here are my raw log entries for ${todayHeader}:
${todaysRawLogs}

Please output my daily summary.`;

// 5. Call NVIDIA NIM API
async function runAgent() {
    console.log(`\n📅 Daily Plan for ${todayHeader}\n`);
    
    if (!API_KEY || API_KEY.includes('YOUR-KEY')) {
        console.log("❌ No NVIDIA API key found or key is invalid.");
        console.log("1. Get key at: https://build.nvidia.com/meta/llama-3.1-70b-instruct");
        console.log("2. Run: export NVIDIA_API_KEY='nvapi-...'");
        process.exit(1);
    }

    try {
        console.log("🤖 Asking NVIDIA Llama 3.1 for your plan...");
        
        const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json', 
                'Authorization': `Bearer ${API_KEY}` 
            },
            body: JSON.stringify({ 
                model: "meta/llama-3.1-70b-instruct",
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: userPrompt }
                ],
                temperature: 0.2,
                max_tokens: 1024
            })
        });
        
        if (!response.ok) {
            const errText = await response.text();
            throw new Error(`API Error ${response.status}: ${errText}`);
        }

        const data = await response.json();
        
        if (!data.choices || data.choices.length === 0) {
            throw new Error("No response from AI.");
        }

        console.log("\n" + data.choices[0].message.content);
        
    } catch (err) {
        console.error("❌ Error:", err.message);
        console.log("\nFallback: Here are your raw logs to review manually:");
        console.log(todaysRawLogs);
    }
}

runAgent();
