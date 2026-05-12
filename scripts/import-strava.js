#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
// --- YOUR CREDENTIALS ---
const CLIENT_ID = "238890";
const CLIENT_SECRET = "b4ce7797cd28efa74dd350e87e209225e4844785";
const AUTH_CODE = "4e65daa51710cbbeecd093e80c361b13395fedb9";
const SCRIPT_DIR = path.join(__dirname, '..');
const LOG_PATH = path.join(SCRIPT_DIR, 'wiki', 'log.md');
const TOKEN_FILE = path.join(SCRIPT_DIR, '.strava_token');
// 1. Exchange Code for Token
async function getInitialToken() {
    console.log("🔑 Exchanging auth code for access token...");
    const url = 'https://www.strava.com/oauth/token';
    const params = new URLSearchParams({
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        code: AUTH_CODE,
        grant_type: 'authorization_code'
    });
    try {
        const response = await fetch(url, { method: 'POST', body: params });
        const data = await response.json();
        if (data.error) throw new Error(`Strava Error: ${data.error}`);
        
        // Save the token
        fs.writeFileSync(TOKEN_FILE, JSON.stringify({
            access_token: data.access_token,
            refresh_token: data.refresh_token,
            expires_at: data.expires_at
        }));
        console.log("✅ Token saved! You only need to do this once.");
        return data.access_token;
    } catch (err) {
        console.error("❌ Failed to get token:", err.message);
        process.exit(1);
    }
}
// 2. Fetch Activities (Last 30 Days)
async function fetchActivities(accessToken) {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const afterTimestamp = Math.floor(thirtyDaysAgo.getTime() / 1000);
    
    const url = `https://www.strava.com/api/v3/athlete/activities?after=${afterTimestamp}&per_page=200`;
    console.log(`📡 Fetching activities since ${thirtyDaysAgo.toDateString()}...`);
    
    const response = await fetch(url, {
        headers: { 'Authorization': `Bearer ${accessToken}` }
    });
    
    const data = await response.json();
    if (data.error) throw new Error(`Strava API Error: ${data.error}`);
    return data;
}
// 3. Append to Log
function appendToLog(activities) {
    if (activities.length === 0) {
        console.log("✨ No activities found in the last 30 days.");
        return;
    }
    let content = "";
    if (fs.existsSync(LOG_PATH)) {
        content = fs.readFileSync(LOG_PATH, 'utf8');
    } else {
        content = `---\ntitle: "Log"\ntags: [meta]\ncreated: ${new Date().toISOString().split('T')[0]}\n---\n\n# Daily Log\n\n`;
    }
    let changes = 0;
    activities.forEach(activity => {
        const dateObj = new Date(activity.start_date);
        const dateStr = dateObj.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
        const timeStr = dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        let emoji = '🏃';
        if (activity.type === 'Ride') emoji = '🚴';
        else if (activity.type === 'Swim') emoji = '🏊';
        else if (activity.type === 'Walk') emoji = '🚶';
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
            console.log(`✅ Added: ${activity.name}`);
        }
    });
    if (changes > 0) {
        fs.writeFileSync(LOG_PATH, content);
        console.log(`\n🎉 Imported ${changes} activities to log.md`);
    } else {
        console.log("✨ All recent activities were already in your log.");
    }
}
// Main
async function main() {
    const tokenData = await getInitialToken();
    if (tokenData) {
        const activities = await fetchActivities(tokenData);
        appendToLog(activities);
    }
}
main();

