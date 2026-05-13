#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { applyRepoEnv } = require('./load-repo-env');

applyRepoEnv(__dirname);

// --- CONFIGURATION ---
const LOG_PATH = path.join(__dirname, '../wiki/log.md');
const ACTIVITY_LOG_PATH = path.join(__dirname, '../wiki/activity/log.md');
const TOKEN_FILE = path.join(__dirname, '../.strava_token');
const REVIEWS_DIR = path.join(__dirname, '../wiki/weekly-reviews');
const API_KEY = process.env.NVIDIA_API_KEY || '';
const CLIENT_ID = "238890";
const CLIENT_SECRET = "b4ce7797cd28efa74dd350e87e209225e4844785";

// --- STRAVA FUNCTIONS ---
async function exchangeToken(token, type) {
    const url = 'https://www.strava.com/oauth/token';
    const params = new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET });
    if (type === 'authorization_code') return null;
    params.append('refresh_token', token);
    params.append('grant_type', 'refresh_token');
    const response = await fetch(url, { method: 'POST', body: params });
    const data = await response.json();
    if (data.error) throw new Error(`Strava Auth Error: ${data.error}`);
    return data;
}

async function fetchStravaActivities() {
    if (!fs.existsSync(TOKEN_FILE)) {
        console.log("⚠️ No Strava token.");
        return [];
    }
    const stored = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
    let finalToken = stored.access_token;
    if (stored.refresh_token) {
        try {
            const newData = await exchangeToken(stored.refresh_token, 'refresh_token');
            finalToken = newData.access_token;
            fs.writeFileSync(TOKEN_FILE, JSON.stringify({
                access_token: newData.access_token,
                refresh_token: newData.refresh_token,
                expires_at: newData.expires_at
            }));
        } catch (e) {
            console.log("⚠️ Token refresh failed.");
        }
    }
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const afterTimestamp = Math.floor(sevenDaysAgo.getTime() / 1000);
    const url = `https://www.strava.com/api/v3/athlete/activities?after=${afterTimestamp}&per_page=10`;
    console.log(`📡 Fetching Strava activities...`);
    const response = await fetch(url, { headers: { 'Authorization': `Bearer ${finalToken}` } });
    if (response.status === 401) throw new Error("Strava token expired.");
    const data = await response.json();
    if (data.error) throw new Error(`Strava API Error: ${data.error}`);
    return data;
}

// THIS IS THE MISSING FUNCTION
function appendStravaToActivityLog(activities) {
    if (activities.length === 0) {
        console.log("✨ No new Strava activities.");
        return;
    }
    if (!fs.existsSync(ACTIVITY_LOG_PATH)) {
        fs.writeFileSync(ACTIVITY_LOG_PATH, `---\ntitle: "Activity Log"\ntags: [activity]\ncreated: ${new Date().toISOString().split('T')[0]}\n---\n\n# Activity Log\n\n`);
    }
    let content = fs.readFileSync(ACTIVITY_LOG_PATH, 'utf8');
    let changes = 0;
    activities.forEach(activity => {
        const dateObj = new Date(activity.start_date);
        const dateStr = dateObj.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
        const timeStr = dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        let emoji = '🏃';
        if (activity.type === 'Ride') emoji = '🚴';
        else if (activity.type === 'Swim') emoji = '🏊';
        const miles = (activity.distance ? activity.distance / 1609.34 : 0).toFixed(2);
        const movingTimeMin = activity.moving_time ? Math.round(activity.moving_time / 60) : 0;
        const logEntry = `- [${timeStr}] ${emoji} ${activity.name} (${miles} mi, ${movingTimeMin} min) #strava`;
        if (!content.includes(logEntry)) {
            const sectionHeader = `## ${dateStr}`;
            if (!content.includes(sectionHeader)) {
                content += `\n${sectionHeader}\n\n${logEntry}\n`;
            } else {
                const regex = new RegExp(`(${sectionHeader}\\n\\n[\\s\\S]*?)(\\n## |$)`);
                content = content.replace(regex, (match, p1, p2) => `${p1}${logEntry}\n${p2}`);
            }
            changes++;
            console.log(`✅ Added to Activity Log: ${activity.name}`);
        }
    });
    if (changes > 0) {
        fs.writeFileSync(ACTIVITY_LOG_PATH, content);
        console.log(`🎉 Imported ${changes} activities to activity/log.md`);
    }
}

// --- SUMMARY FUNCTIONS ---
function getWeeklyLog() {
    let mainLog = "", activityLog = "";
    if (fs.existsSync(LOG_PATH)) {
        const c = fs.readFileSync(LOG_PATH, 'utf8');
        mainLog = c.split('\n').slice(-1000).join('\n');
    }
    if (fs.existsSync(ACTIVITY_LOG_PATH)) {
        const c = fs.readFileSync(ACTIVITY_LOG_PATH, 'utf8');
        activityLog = "\n--- FITNESS DATA ---\n" + c.split('\n').slice(-500).join('\n');
    }
    return mainLog + activityLog;
}

function getWeekNumber(d) {
    d = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    var yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    var weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return [d.getUTCFullYear(), weekNo.toString().padStart(2, '0')];
}

async function generateAndSaveSummary(logData) {
    if (!API_KEY) {
        console.log("❌ No NVIDIA API Key found.");
        return;
    }
    const systemPrompt = `Summarize this weekly log. Include: 1. 🏆 Key Wins, 2. 🏃 Fitness, 3. 💡 Ideas, 4. ⚠️ Attention. Be concise.`;
    const userPrompt = `Here is my log:\n${logData}`;
    try {
        console.log("🤖 Generating weekly summary...");
        const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_KEY}` },
            body: JSON.stringify({
                model: "meta/llama-3.1-70b-instruct",
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: userPrompt }
                ],
                temperature: 0.3,
                max_tokens: 1500
            })
        });
        const data = await response.json();
        if (data.error) throw new Error(data.error.message);
        const summaryContent = data.choices[0].message.content;
        const [year, weekNum] = getWeekNumber(new Date());
        const fileName = `${year}-W${weekNum}.md`;
        const filePath = path.join(REVIEWS_DIR, fileName);
        if (!fs.existsSync(REVIEWS_DIR)) fs.mkdirSync(REVIEWS_DIR, { recursive: true });
        const fileContent = `---\ntitle: "Weekly Review ${year} Week ${weekNum}"\ntags: [weekly-review, meta]\ncreated: ${new Date().toISOString().split('T')[0]}\nweek: ${weekNum}\nyear: ${year}\n---\n\n# Weekly Review: ${year} Week ${weekNum}\n\n${summaryContent}\n`;
        fs.writeFileSync(filePath, fileContent);
        console.log(`\n💾 Saved to: wiki/weekly-reviews/${fileName}`);
        console.log("\n--- 📅 SUMMARY PREVIEW ---\n");
        console.log(summaryContent);
    } catch (err) {
        console.error("❌ Summary Error:", err.message);
    }
}

// --- MAIN ---
async function main() {
    console.log("🚀 Starting Weekly Update...\n");
    // 1. Triage
    try {
        console.log("🧠 Running Triage Agent...");
        const { execSync } = require('child_process');
        execSync(`"${process.execPath}" "${path.join(__dirname, 'triage-agent.js')}"`, { stdio: 'inherit' });
    } catch (e) {
        console.log("⚠️ Triage failed:", e.message);
    }
    // 2. Strava
    try {
        const activities = await fetchStravaActivities();
        if (activities && activities.length > 0) {
            appendStravaToActivityLog(activities);
        }
    } catch (e) {
        console.log("⚠️ Skipped Strava:", e.message);
    }
    // 3. Summary
    const weeklyLog = getWeeklyLog();
    if (weeklyLog.trim()) {
        await generateAndSaveSummary(weeklyLog);
    } else {
        console.log("📝 No data to summarize.");
    }
}

main();