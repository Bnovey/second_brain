#!/usr/bin/env node
'use strict';

/**
 * One-time migration:
 * - Rename notes like `YYYY-MM-DDTHH-MM-SS-...md` → `YYYY-MM-DD-HH-MM-SS-...md`
 * - Update any `[[notes/<slug>]]` links across markdown files under `wiki/`
 */

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');
const WIKI_DIR = path.join(REPO_ROOT, 'wiki');
const NOTES_DIR = path.join(WIKI_DIR, 'notes');

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

function main() {
  if (!fs.existsSync(NOTES_DIR)) {
    console.log('No notes directory found.');
    process.exit(0);
  }

  const noteFiles = fs.readdirSync(NOTES_DIR).filter(f => f.endsWith('.md'));
  const renames = new Map(); // oldBase -> newBase

  for (const f of noteFiles) {
    const m = f.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}-\d{2}-\d{2})(-.+\.md)$/);
    if (!m) continue;
    const oldBase = f.replace(/\.md$/, '');
    const newName = `${m[1]}-${m[2]}${m[3]}`;
    const newBase = newName.replace(/\.md$/, '');

    // Avoid collisions (very unlikely): if exists, skip and report.
    const oldPath = path.join(NOTES_DIR, f);
    const newPath = path.join(NOTES_DIR, newName);
    if (fs.existsSync(newPath)) {
      console.log(`SKIP (target exists): ${f} -> ${newName}`);
      continue;
    }
    fs.renameSync(oldPath, newPath);
    renames.set(oldBase, newBase);
    console.log(`RENAMED: ${f} -> ${newName}`);
  }

  if (renames.size === 0) {
    console.log('No note filenames needed renaming.');
    process.exit(0);
  }

  const mdFiles = walk(WIKI_DIR).filter(p => p.endsWith('.md'));
  let linkEdits = 0;
  for (const filePath of mdFiles) {
    let text = fs.readFileSync(filePath, 'utf8');
    let changed = false;
    for (const [oldBase, newBase] of renames) {
      const from = `[[notes/${oldBase}]]`;
      const to = `[[notes/${newBase}]]`;
      if (text.includes(from)) {
        text = text.split(from).join(to);
        changed = true;
      }
    }
    if (changed) {
      fs.writeFileSync(filePath, text);
      linkEdits++;
      console.log(`UPDATED LINKS: ${path.relative(REPO_ROOT, filePath)}`);
    }
  }

  console.log(`\nDone. Renamed ${renames.size} note(s); updated ${linkEdits} file(s) with links.`);
}

main();
