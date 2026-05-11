#!/usr/bin/env python3
"""
Simple Phone-to-Wiki Import Script (File-based)

This script watches a simple text file. You can sync this file from your phone
using any cloud service (iCloud, Dropbox, Google Drive), then run this script
to import the contents to your inbox.

How to use:
1. Create a file called "phone-dump.txt" in your cloud sync folder
2. On your phone, append text to this file (via iCloud Drive, Dropbox app, etc.)
3. Run this script: python scripts/import-phone-notes-simple.py
4. Contents are moved to inbox.md with timestamps
5. phone-dump.txt is cleared for next time
"""

from datetime import datetime
from pathlib import Path
import os

# Configuration
DUMP_FILE = Path(__file__).parent.parent / "phone-dump.txt"
INBOX_PATH = Path(__file__).parent.parent / "wiki" / "inbox.md"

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
    
    # Add phone imports section if needed
    if "## Phone Imports" not in content:
        with open(INBOX_PATH, 'a') as f:
            f.write(f"\n## Phone Imports\n\n")
    
    # Append the line with timestamp
    with open(INBOX_PATH, 'a') as f:
        f.write(f"- [{date_str}] {text}\n")
    
    print(f"✅ Imported: {text[:60]}...")

def main():
    """Main function to import messages."""
    if not DUMP_FILE.exists():
        print("📝 No phone-dump.txt found. Create one to start capturing notes!")
        print(f"   Expected location: {DUMP_FILE}")
        return
    
    content = DUMP_FILE.read_text().strip()
    
    if not content:
        print("✨ phone-dump.txt is empty. No new messages to import.")
        return
    
    lines = content.split('\n')
    date_str = datetime.now().strftime("%Y-%m-%d %H:%M")
    
    imported = 0
    for line in lines:
        line = line.strip()
        if line:  # Skip empty lines
            append_to_inbox(line, date_str)
            imported += 1
    
    # Clear the dump file
    DUMP_FILE.write_text("")
    
    print(f"\n🎉 Imported {imported} message(s) to inbox.md")
    print("📝 Open wiki/inbox.md to triage your thoughts!")

if __name__ == "__main__":
    main()
