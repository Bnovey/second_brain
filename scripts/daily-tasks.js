#!/usr/bin/env node
/**
 * Daily Tasks Agent (v3.0 - Global Scan)
 *
 * 1. Runs Triage Agent first.
 * 2. Scans ALL active folders (tasks, ideas, learning, projects) for today's items.
 * 3. Shows pending carry-overs from previous days.
 * 4. Displays a unified daily dashboard.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { applyRepoEnv } = require('./load-repo-env');
const { sortTasksNewestFirst } = require('./repo-markdown-helpers');

applyRepoEnv(__dirname);

const WIKI_DIR = path.join(__dirname, '../wiki');
const API_KEY = process.env.NVIDIA_API_KEY || '';

// Folders to scan for daily items
const SCAN_FOLDERS = ['tasks', 'ideas', 'learning', 'projects', 'health', 'people', 'resources', 'companies', 'jobs', 'goals', 'areas'];

// 1. Run Triage First
async function runTriage() {
    console.log("🧠 Running Triage Agent...\n");
    try {
        const triageScript = path.join(__dirname, 'triage-agent.js');
        execSync(`"${process.execPath}" "${triageScript}"`, { stdio: 'inherit' });
    } catch (e) {
        console.log("⚠️ Triage failed or skipped:", e.message);
    }
    console.log("\n---\n");
}

// 2. Scan All Folders for Today's Items
// Matches headers written by triage-agent: "Monday, May 11, 2026"
const DATE_HEADER_RE = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), \w+ \d+, \d{4}$/;

const LOG_PATH = path.join(WIKI_DIR, 'log.md');

function scanFolders() {
    const todayStr = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const results = {
        today: [],
        carryOver: [],
        backlog: [],
        todayLog: []
    };

    // Collect today's raw log entries
    if (fs.existsSync(LOG_PATH)) {
        const logLines = fs.readFileSync(LOG_PATH, 'utf8').split('\n');
        let inTodayLog = false;
        logLines.forEach(line => {
            if (line.startsWith('## ')) {
                inTodayLog = (line.replace('## ', '').trim() === todayStr);
            } else if (inTodayLog && line.trim().startsWith('- [')) {
                results.todayLog.push(line.trim());
            }
        });
    }

    SCAN_FOLDERS.forEach(folder => {
        const folderPath = path.join(WIKI_DIR, folder);
        if (!fs.existsSync(folderPath)) return;

        const files = fs.readdirSync(folderPath).filter(f => f.endsWith('.md'));

        files.forEach(file => {
            const filePath = path.join(folderPath, file);
            const content = fs.readFileSync(filePath, 'utf8');
            const lines = content.split('\n');
            let currentDateHeader = null;
            let currentTopicHeader = null;

            lines.forEach(line => {
                if (line.startsWith('## ')) {
                    const header = line.replace('## ', '').trim();
                    if (DATE_HEADER_RE.test(header)) {
                        currentDateHeader = header;
                        currentTopicHeader = null;
                    } else {
                        currentDateHeader = null;
                        currentTopicHeader = header;
                    }
                }

                if (line.trim().startsWith('- [ ]') && line.trim() !== '- [ ]') {
                    if (currentDateHeader === todayStr) {
                        results.today.push({ category: folder, text: line.trim(), file });
                    } else if (currentDateHeader !== null) {
                        results.carryOver.push({ category: folder, date: currentDateHeader, text: line.trim(), file });
                    } else if (currentTopicHeader !== null) {
                        results.backlog.push({ category: folder, section: currentTopicHeader, text: line.trim(), file });
                    }
                }
            });
        });
    });

    results.today = sortTasksNewestFirst(results.today);
    results.carryOver = sortTasksNewestFirst(results.carryOver);

    return results;
}

// 3. Display Dashboard
function displayDashboard(data) {
    const todayStr = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

    console.log(`\n📅 Daily Dashboard for ${todayStr}\n`);

    // 1. Show Carry Overs (Urgent!)
    if (data.carryOver.length > 0) {
        console.log(`⚠️  CARRY OVER (${data.carryOver.length} pending from past):\n`);
        // Group by category
        const byCat = {};
        data.carryOver.forEach(item => {
            if (!byCat[item.category]) byCat[item.category] = [];
            byCat[item.category].push(item);
        });

        Object.entries(byCat).forEach(([cat, items]) => {
            console.log(`**${cat.toUpperCase()}**`);
            items.forEach(i => console.log(`  ${i.text} _(from ${i.date})_`));
        });
        console.log("");
    } else {
        console.log("✅ No carry-over tasks. You're clear!\n");
    }

    // 2. Today's triage-sorted items
    if (data.today.length > 0) {
        console.log(`🆕 TODAY'S SORTED ITEMS (${data.today.length}):\n`);
        const byCat = {};
        data.today.forEach(item => {
            if (!byCat[item.category]) byCat[item.category] = [];
            byCat[item.category].push(item);
        });
        Object.entries(byCat).forEach(([cat, items]) => {
            console.log(`**${cat.toUpperCase()}**`);
            items.forEach(i => console.log(`  ${i.text}`));
        });
        console.log("");
    }

    // 4. Today's raw log
    if (data.todayLog.length > 0) {
        console.log(`📓 TODAY'S LOG:\n`);
        data.todayLog.forEach(line => console.log(`  ${line}`));
        console.log("");
    }

    if (data.carryOver.length === 0 && data.today.length === 0) {
        console.log("🎉 Everything is organized and complete. Enjoy your day!");
    }
}

// Main
async function main() {
    const data = scanFolders();
    displayDashboard(data);
}

main();
