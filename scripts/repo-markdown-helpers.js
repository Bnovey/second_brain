'use strict';

/** `## Monday, May 12, 2026` style headings (weekday date sections in logs / tasks). */
const WEEKDAY_DATE_H2 = /^##\s+(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),\s+/i;

/**
 * When creating a brand-new weekday date section, put it above older weekday
 * sections so the vault stays reverse-chronological by day.
 */
function insertNewWeekdayDateSection(fileContent, h2Line, blockText) {
  const body = String(blockText).trimEnd();
  const bodyLines = body ? body.split('\n') : [];
  const sectionLines = [h2Line, '', ...bodyLines];

  const lines = fileContent.replace(/\r\n/g, '\n').split('\n');
  let insertAt = -1;
  for (let i = 0; i < lines.length; i++) {
    if (WEEKDAY_DATE_H2.test(lines[i])) {
      insertAt = i;
      break;
    }
  }
  if (insertAt === -1) {
    const base = fileContent.replace(/\r\n/g, '\n').trimEnd();
    const sep = base.endsWith('\n') ? '\n' : '\n\n';
    return `${base}${sep}${sectionLines.join('\n')}`;
  }
  const out = [...lines.slice(0, insertAt), ...sectionLines, ...lines.slice(insertAt)];
  return out.join('\n');
}

/**
 * Insert `block` immediately after the first `## ...` heading line `h2Line`
 * (no trailing newline on `h2Line`), before the rest of that section's body.
 * New bullets within a day: newest at top of that section.
 *
 * If `h2Line` does not exist yet: create that weekday `##` section **above**
 * any older weekday date sections (reverse-chronological days in Obsidian).
 */
function prependAfterH2InString(fileContent, h2Line, block) {
  const raw = typeof block === 'string' ? block.trimEnd() : block.join('\n').trimEnd();
  const blockText = raw.endsWith('\n') ? raw : `${raw}\n`;

  if (!fileContent.includes(h2Line)) {
    return insertNewWeekdayDateSection(fileContent, h2Line, blockText);
  }
  const idx = fileContent.indexOf(h2Line);
  if (idx === -1) return insertNewWeekdayDateSection(fileContent, h2Line, blockText);
  let pos = idx + h2Line.length;
  while (pos < fileContent.length && fileContent[pos] === '\n') pos++;
  return fileContent.slice(0, pos) + blockText + fileContent.slice(pos);
}

/** Parse `[M/D/YYYY]` from a task line for sorting (0 if missing). */
function taskStampTime(text) {
  const m = String(text).match(/\[(\d{1,2})\/(\d{1,2})\/(\d{4})\]/);
  if (!m) return 0;
  const mo = parseInt(m[1], 10);
  const d = parseInt(m[2], 10);
  const y = parseInt(m[3], 10);
  if (y < 2000 || mo < 1 || mo > 12) return 0;
  return new Date(y, mo - 1, d).getTime();
}

/** Newest dated stamp first; tie-break by line text. */
function sortTasksNewestFirst(arr) {
  return arr.slice().sort((a, b) => {
    const dt = taskStampTime(b.text) - taskStampTime(a.text);
    if (dt !== 0) return dt;
    return String(b.text).localeCompare(String(a.text));
  });
}

module.exports = { prependAfterH2InString, insertNewWeekdayDateSection, taskStampTime, sortTasksNewestFirst };
