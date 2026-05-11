#!/usr/bin/env python3
"""
Import phone notes from Telegram to wiki/inbox.md

Setup:
1. Get bot token: Message @BotFather on Telegram, send /newbot, follow prompts
2. Start chat with your bot: Search your bot's name, send /start
3. Get your Chat ID: Send /start to @userinfobot on Telegram
4. Run this script: python scripts/import-phone-notes.py

Usage:
- Send messages to your bot throughout the day
- When at computer, run this script to import them to inbox.md
"""

import os
import sys
import requests
from datetime import datetime
from pathlib import Path

# Configuration
INBOX_PATH = Path(__file__).parent.parent / "wiki" / "inbox.md"
BASE_URL = "https://api.telegram.org/bot"

def get_config_from_user():
    """Get bot token and chat ID from user if not in env vars."""
    token = os.getenv("TELEGRAM_BOT_TOKEN", "")
    chat_id = os.getenv("TELEGRAM_CHAT_ID", "")
    
    if not token:
        print("\n🤖 Telegram Bot Setup")
        print("1. Open Telegram, search for @BotFather")
        print("2. Send /newbot and follow instructions")
        print("3. Copy the bot token it gives you")
        token = input("\nEnter your bot token: ").strip()
        
        print("\n4. Search for your new bot in Telegram, send /start")
        print("5. Search for @userinfobot, send /start to get your Chat ID")
        chat_id = input("6. Enter your Chat ID (numeric): ").strip()
        
        print(f"\n💡 Pro tip: Set these as environment variables to skip setup:")
        print(f"   export TELEGRAM_BOT_TOKEN='{token}'")
        print(f"   export TELEGRAM_CHAT_ID='{chat_id}'")
        print()
    
    return token, chat_id

def get_updates(token, chat_id, offset=0):
    """Get updates from Telegram using requests."""
    url = f"{BASE_URL}{token}/getUpdates"
    params = {
        "offset": offset,
        "timeout": 10
    }
    try:
        response = requests.get(url, params=params, timeout=10)
        response.raise_for_status()
        data = response.json()
        return data.get("result", [])
    except Exception as e:
        print(f"Error getting updates: {e}")
        return []

def append_to_inbox(text, date_str):
    """Append text to inbox.md."""
    if not INBOX_PATH.exists():
        # Create basic inbox if it doesn't exist
        initial_content = f"""---
title: "Inbox"
tags: [meta, inbox]
created: {date_str[:10]}
updated: {date_str[:10]}
---

# Inbox

Quick capture - triage later.

"""
        INBOX_PATH.write_text(initial_content)
    
    content = INBOX_PATH.read_text()
    
    # Find the end of the file (after any frontmatter)
    lines = content.split('\n')
    
    # Check if we need to add a section header
    if "## Phone Imports" not in content:
        # Add section header if not present
        timestamp_line = f"\n## Phone Imports\n\n- [{date_str}] {text}\n"
    else:
        timestamp_line = f"- [{date_str}] {text}\n"
    
    # Append to file
    with open(INBOX_PATH, 'a') as f:
        if "## Phone Imports" not in content:
            f.write(timestamp_line)
        else:
            # Find the right place to insert
            f.write(timestamp_line)
    
    print(f"✅ Imported to inbox.md: {text[:50]}...")

def main():
    """Main function to import messages."""
    token, chat_id = get_config_from_user()
    
    if not token or not chat_id:
        print("❌ Bot token and Chat ID are required.")
        sys.exit(1)
    
    # Get updates
    print("📥 Fetching messages from Telegram...")
    updates = get_updates(token, chat_id)
    
    if not updates:
        print("✨ No new messages to import.")
        return
    
    imported = 0
    last_update_id = 0
    
    for update in updates:
        update_id = update.get("update_id")
        last_update_id = max(last_update_id, update_id)
        
        message = update.get("message")
        if message and message.get("text"):
            text = message["text"]
            # Skip commands
            if text.startswith('/'):
                continue
            
            # Verify chat ID matches (security)
            if str(message["chat"]["id"]) != str(chat_id):
                continue
                
            date_obj = datetime.fromtimestamp(message["date"])
            date_str = date_obj.strftime("%Y-%m-%d %H:%M")
            append_to_inbox(text, date_str)
            imported += 1
    
    print(f"\n🎉 Imported {imported} message(s) to inbox.md")
    print("📝 Open wiki/inbox.md to triage your thoughts!")
    
    # Mark as read by acknowledging the update (optional, keeps queue clean)
    # We update offset to be last_update_id + 1
    if last_update_id > 0:
        # Just print confirmation, actual marking happens by requesting with offset
        pass

if __name__ == "__main__":
    main()
