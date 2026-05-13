#!/usr/bin/env node
/**
 * Simple Daily Import: Telegram -> log.md
 * 
 * 1. Fetches messages from your Telegram bot.
 * 2. Appends them to wiki/log.md grouped by date.
 * 3. Marks messages as "read" (offset) so they aren't imported twice.
 */

const fs = require('fs');
const path = require('path');
const { applyRepoEnv } = require('./load-repo-env');

applyRepoEnv(__dirname);

// Config
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';
const LOG_PATH = path.join(__dirname, '../wiki/log.md');
const OFFSET_FILE = path.join(__dirname, '../.telegram_offset');

// Helpers
const getOffset = () => {
    if (!fs.existsSync(OFFSET_FILE)) return 0;
    return parseInt(fs.readFileSync(OFFSET_FILE, 'utf8').trim(), 10) || 0;
};

const saveOffset = (offset) => fs.writeFileSync(OFFSET_FILE, offset.toString());

const getLogContent = () => {
    if (!fs.existsSync(LOG_PATH)) return `---\ntitle: "Log"\ntags: [meta, log]\ncreated: 2026-05-10\nupdated: 2026-05-10\n---\n\n# Daily Log\n\n`;
    return fs.readFileSync(LOG_PATH, 'utf8');
};

const saveLog = (content) => fs.writeFileSync(LOG_PATH, content);

// Main
async function main() {
    if (!BOT_TOKEN || !CHAT_ID) {
        console.log("❌ Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID in environment.");
        console.log("Run: export TELEGRAM_BOT_TOKEN='...' && export TELEGRAM_CHAT_ID='...'");
        process.exit(1);
    }

    const offset = getOffset();
    console.log("📥 Fetching messages since offset", offset);

    const url = `https://api.telegram.org/bot${BOT_TOKEN}/getUpdates?offset=${offset}&timeout=10`;
    
    try {
        const res = await fetch(url);
        const data = await res.json();
        
        if (!data.result || data.result.length === 0) {
            console.log("✨ No new messages.");
            return;
        }

        let logContent = getLogContent();
        let newOffset = offset;
        let importCount = 0;

        // Group messages by date string (YYYY-MM-DD)
        const messagesByDate = {};

        data.result.forEach(update => {
            const msg = update.message;
            if (!msg || !msg.text || msg.text.startsWith('/')) return;

            // Security check
            if (msg.chat.id.toString() !== CHAT_ID) return;

            const dateStr = new Date(msg.date * 1000).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
            const timeStr = new Date(msg.date * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            
            if (!messagesByDate[dateStr]) messagesByDate[dateStr] = [];
            messagesByDate[dateStr].push(`- [${timeStr}] ${msg.text}`);
            
            if (update.update_id >= newOffset) newOffset = update.update_id + 1;
            importCount++;
        });

        if (importCount === 0) {
            console.log("✨ No valid messages to import.");
            saveOffset(newOffset); // Acknowledge even if no valid messages
            return;
        }

        // Append to log
        Object.entries(messagesByDate).forEach(([dateHeader, lines]) => {
            const sectionHeader = `## ${dateHeader}`;
            if (!logContent.includes(sectionHeader)) {
                logContent += `\n${sectionHeader}\n\n`;
            }
            logContent += lines.join('\n') + '\n';
        });

        saveLog(logContent);
        saveOffset(newOffset);
        console.log(`✅ Imported ${importCount} messages to log.md`);

        // Auto-triage so items are ready before you run `today`
        console.log("\n🧠 Running triage...");
        const { execSync } = require('child_process');
        try {
            execSync(`"${process.execPath}" "${path.join(__dirname, 'triage-agent.js')}"`, { stdio: 'inherit' });
        } catch (e) {
            console.log("⚠️ Triage failed:", e.message);
        }

    } catch (err) {
        console.error("❌ Error:", err.message);
    }
}

main();
