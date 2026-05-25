#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { execSync, spawn } = require('child_process');
const { loadRepoEnv } = require('./load-repo-env');
const { prependAfterH2InString, insertNewWeekdayDateSection, sortTasksNewestFirst } = require('./repo-markdown-helpers');

const WIKI_DIR = path.join(__dirname, '../wiki');
const LOG_PATH = path.join(WIKI_DIR, 'log.md');
const NOTEBOOK_DIR = path.join(WIKI_DIR, 'notes');
const REVIEWS_DIR = path.join(WIKI_DIR, 'weekly-reviews');

/** First Weekly Review entry after launching `brain` runs weekly-summary.js; later entries in the same process only read the week file. Resets when you quit the dashboard. */
let weeklySummaryRanThisBrainSession = false;

// ── Sage palette ─────────────────────────────────────────────────────────────
// Background: muted dark green-gray.  Foreground: pale cream + soft sage accents.
const c = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  red: '\x1b[38;5;217m',     // pale salmon
  green: '\x1b[38;5;157m',   // pale mint
  yellow: '\x1b[38;5;229m',  // cream
  white: '\x1b[38;5;254m',   // soft off-white
  dim: '\x1b[38;5;151m',     // muted sage
  // Soft accents for borders / highlights (low-saturation, pastel)
  cyan: '\x1b[38;5;151m',
  blue: '\x1b[38;5;152m',
  magenta: '\x1b[38;5;182m',
  border: '\x1b[38;5;151m',  // single-line box borders
  bgMain: '\x1b[48;5;23m',   // dark sage (was 22, paler now)
  bgEl: '\x1b[48;5;23m',
  bgMid: '\x1b[48;5;24m',    // one shade lighter for headers
  bgBlack: '\x1b[48;5;23m',
  bgBlue: '\x1b[48;5;24m',
};
c.bgTile = c.bgMain;

const BG = c.bgMain;
const cols = () => process.stdout.columns || 80;
const stripAnsi = s => s.replace(/\x1b\[[0-9;]*m/g, '');

// Visual width: emoji count as 2 columns
function vw(str) {
  const s = stripAnsi(str);
  let w = 0;
  for (const ch of s) w += ch.codePointAt(0) > 0x2e7f ? 2 : 1;
  return w;
}

// ── Alternate screen (like vim/less — restores terminal on exit) ──────────────
process.stdout.write('\x1b[?1049h');
const exitAltScreen = () => process.stdout.write('\x1b[?1049l\x1b[?25h');
process.on('exit', exitAltScreen);
process.on('SIGINT',  () => { exitAltScreen(); process.exit(0); });
process.on('SIGTERM', () => { exitAltScreen(); process.exit(0); });

// ── console.log override: every line padded to terminal width on BG ───────────
const _rawLog = console.log.bind(console);
console.log = (...args) => {
  const text = args.length === 0 ? '' : args.join(' ');
  text.split('\n').forEach(line => {
    // Re-apply BG after any reset so background never drops to terminal default
    const painted = line.replace(/\x1b\[0m/g, `\x1b[0m${BG}${c.white}`);
    const pad = Math.max(0, cols() - vw(line));
    process.stdout.write(`${BG}${c.white}${painted}${BG}${' '.repeat(pad)}${BG}${c.white}\n`);
  });
};

function clearScreen() {
  process.stdout.write('\x1b[?25l\x1b[2J\x1b[H');
  const rowCount = process.stdout.rows || 24;
  const w = cols();
  const fullRow = `${BG}${' '.repeat(w)}${BG}${c.white}\n`;
  for (let i = 0; i < rowCount; i++) {
    process.stdout.write(fullRow);
  }
  process.stdout.write('\x1b[H');
}
function showCursor() {
  process.stdout.write('\x1b[?25h');
}

/**
 * After printing a box of exactly `lineCount` lines (each newline-terminated), the
 * cursor sits on the following row. Move up to the first box row, erase each
 * row (EL), return to the first row — then the caller can redraw the box.
 * Used instead of DEC save/restore, which misbehaves in some integrated terminals.
 */
function moveUpClearAndRewind(lineCount) {
  if (lineCount < 1) return;
  process.stdout.write(`\x1b[${lineCount}A`);
  for (let i = 0; i < lineCount; i++) {
    process.stdout.write('\x1b[2K');
    if (i < lineCount - 1) process.stdout.write('\x1b[1B');
  }
  if (lineCount > 1) process.stdout.write(`\x1b[${lineCount - 1}A`);
}

// ── Custom styled select / input (replaces prompts library) ──────────────────
readline.emitKeypressEvents(process.stdin);

async function select(message, choices) {
  return new Promise(resolve => {
    let idx = 0;
    let drawn = false;

    const render = () => {
      const lineCount = choices.length + 2;
      if (drawn) moveUpClearAndRewind(lineCount);
      drawn = true;

      const L = uiLeftPad();
      const right = `${BG}${' '.repeat(uiRightPad(L, W))}${BG}${c.white}\n`;
      const border = '─'.repeat(W - 2);
      const left = `${BG}${c.white}${' '.repeat(L)}`;
      process.stdout.write(`${left}${c.border}┌${border}┐${right}`);

      choices.forEach((ch, i) => {
        const isSelected = i === idx;
        const marker = isSelected ? `${c.bright}${c.yellow}›${c.white}` : ` `;
        const label = ` ${marker} ${ch.title}`;
        const pad = Math.max(0, W - vw(label) - 2);
        process.stdout.write(`${left}${c.border}│${c.white}${label}${' '.repeat(pad)}${c.border}│${right}`);
      });

      process.stdout.write(`${left}${c.border}└${border}┘${right}`);
    };

    showCursor();
    render();
    if (process.stdin.isTTY) process.stdin.setRawMode(true);

    const cleanup = () => {
      process.stdin.removeListener('keypress', onKey);
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
    };

    const onKey = (str, key) => {
      if (!key) return;
      if (key.ctrl && key.name === 'c') { cleanup(); exitAltScreen(); process.exit(0); }
      if (key.name === 'up') { if (idx > 0) idx--; render(); }
      else if (key.name === 'down') { if (idx < choices.length - 1) idx++; render(); }
      else if (key.name === 'return') { cleanup(); resolve(choices[idx].value); }
      else if (key.name === 'escape') { cleanup(); resolve(null); }
    };

    process.stdin.on('keypress', onKey);
  });
}

// Multi-select picker. Space toggles the highlighted row, `a` toggles all,
// Enter resolves to an array of selected `.value`s (in choice order), Esc
// resolves to null.
async function multiSelect(message, choices, hint = 'Space to toggle · a = toggle all · Enter to confirm · Esc to cancel') {
  return new Promise(resolve => {
    let idx = 0;
    const picked = new Set();
    let drawn = false;

    const render = () => {
      const lineCount = choices.length + 4;
      if (drawn) moveUpClearAndRewind(lineCount);
      drawn = true;

      const L = uiLeftPad();
      const right = `${BG}${' '.repeat(uiRightPad(L, W))}${BG}${c.white}\n`;
      const border = '─'.repeat(W - 2);
      const left = `${BG}${c.white}${' '.repeat(L)}`;
      process.stdout.write(`${left}${c.border}┌${border}┐${right}`);

      const titleLabel = ` ${c.bright}${message}${c.white}`;
      const titlePad = Math.max(0, W - vw(titleLabel) - 2);
      process.stdout.write(`${left}${c.border}│${c.white}${titleLabel}${' '.repeat(titlePad)}${c.border}│${right}`);

      choices.forEach((ch, i) => {
        const isCursor = i === idx;
        const isPicked = picked.has(i);
        const cursorMark = isCursor ? `${c.bright}${c.yellow}›${c.white}` : ' ';
        const box = isPicked ? `${c.green}[x]${c.white}` : `${c.dim}[ ]${c.white}`;
        const label = ` ${cursorMark} ${box} ${ch.title}`;
        const pad = Math.max(0, W - vw(label) - 2);
        process.stdout.write(`${left}${c.border}│${c.white}${label}${' '.repeat(pad)}${c.border}│${right}`);
      });

      const hintLabel = ` ${c.dim}${hint}${c.white}`;
      const hintPad = Math.max(0, W - vw(hintLabel) - 2);
      process.stdout.write(`${left}${c.border}│${c.white}${hintLabel}${' '.repeat(hintPad)}${c.border}│${right}`);
      process.stdout.write(`${left}${c.border}└${border}┘${right}`);
    };

    showCursor();
    render();
    if (process.stdin.isTTY) process.stdin.setRawMode(true);

    const cleanup = () => {
      process.stdin.removeListener('keypress', onKey);
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
    };

    const onKey = (str, key) => {
      if (!key) return;
      if (key.ctrl && key.name === 'c') { cleanup(); exitAltScreen(); process.exit(0); }
      else if (key.name === 'up')   { if (idx > 0) idx--; render(); }
      else if (key.name === 'down') { if (idx < choices.length - 1) idx++; render(); }
      else if (key.name === 'space') {
        if (picked.has(idx)) picked.delete(idx); else picked.add(idx);
        render();
      }
      else if (str === 'a' || str === 'A') {
        if (picked.size === choices.length) picked.clear();
        else for (let i = 0; i < choices.length; i++) picked.add(i);
        render();
      }
      else if (key.name === 'return') {
        cleanup();
        const ordered = [...picked].sort((a, b) => a - b).map(i => choices[i].value);
        resolve(ordered);
      }
      else if (key.name === 'escape') { cleanup(); resolve(null); }
    };

    process.stdin.on('keypress', onKey);
  });
}

function escapeNoteTitleForYaml(title) {
  return title.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Simple notepad-style editor (not code-like): new lines with Enter or Tab,
 * arrows to move, Backspace deletes or joins lines, Ctrl+O saves, Esc cancels.
 */
async function inputMultiline(help, initial = "") {
  let lines = initial.length === 0 ? [""] : initial.split("\n");
  let row = lines.length - 1;
  let col = lines[row].length;

  const indent = 2;
  const headerLines = 3;

  function redraw() {
    clearScreen();
    const L = uiLeftPad();
    const pad = ' '.repeat(L + 2);
    console.log(`${pad}${c.bright}${c.white}${help}`);
    console.log(`${pad}${c.dim}Enter or Tab: new line  ·  arrows: move  ·  Ctrl+O: save  ·  Esc: cancel`);
    console.log('');
    lines.forEach((ln) => {
      const rp = Math.max(0, cols() - L - indent - vw(ln));
      process.stdout.write(`${BG}${c.white}${' '.repeat(L)}${' '.repeat(indent)}${ln}${BG}${' '.repeat(rp)}${BG}${c.white}\n`);
    });
    const termRow = headerLines + 1 + row;
    const termCol = L + indent + col + 1;
    process.stdout.write(`\x1b[${termRow};${termCol}H\x1b[?25h`);
  }

  return new Promise(resolve => {
    showCursor();
    if (process.stdin.isTTY) process.stdin.setRawMode(true);

    const cleanup = () => {
      process.stdin.removeListener('keypress', onKey);
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
    };

    const finish = (value) => {
      cleanup();
      resolve(value);
    };

    redraw();

    const onKey = (str, key) => {
      if (!key) return;
      if (key.ctrl && key.name === 'c') {
        cleanup();
        exitAltScreen();
        process.exit(0);
      }
      if (key.ctrl && key.name === 'o') {
        finish(lines.join('\n'));
        return;
      }
      if (key.name === 'escape') {
        finish(null);
        return;
      }

      const line = lines[row] || '';

      if (key.name === 'return' || key.name === 'tab' || str === '\t') {
        const before = line.slice(0, col);
        const after = line.slice(col);
        lines[row] = before;
        lines.splice(row + 1, 0, after);
        row++;
        col = 0;
        redraw();
        return;
      }

      if (key.name === 'backspace') {
        if (col > 0) {
          lines[row] = line.slice(0, col - 1) + line.slice(col);
          col--;
        } else if (row > 0) {
          const prevLen = lines[row - 1].length;
          lines[row - 1] += lines[row];
          lines.splice(row, 1);
          row--;
          col = prevLen;
        }
        redraw();
        return;
      }

      if (key.name === 'up' && row > 0) {
        row--;
        col = Math.min(col, lines[row].length);
        redraw();
        return;
      }
      if (key.name === 'down' && row < lines.length - 1) {
        row++;
        col = Math.min(col, lines[row].length);
        redraw();
        return;
      }
      if (key.name === 'left') {
        if (col > 0) col--;
        else if (row > 0) {
          row--;
          col = lines[row].length;
        }
        redraw();
        return;
      }
      if (key.name === 'right') {
        if (col < line.length) col++;
        else if (row < lines.length - 1) {
          row++;
          col = 0;
        }
        redraw();
        return;
      }

      if (str && !key.ctrl && !key.meta && str !== '\r') {
        lines[row] = line.slice(0, col) + str + line.slice(col);
        col += str.length;
        redraw();
      }
    };

    process.stdin.on('keypress', onKey);
  });
}

async function input(message) {
  return new Promise(resolve => {
    showCursor();
    const pad = ' '.repeat(uiLeftPad() + 2);
    console.log(`${pad}${c.dim}${message}`);
    process.stdout.write(`${BG}${c.white}${pad}${c.border}› ${c.white}`);

    let text = '';
    if (process.stdin.isTTY) process.stdin.setRawMode(true);

    const cleanup = () => {
      process.stdin.removeListener('keypress', onKey);
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
    };

    const onKey = (str, key) => {
      if (!key) return;
      if (key.ctrl && key.name === 'c') { cleanup(); exitAltScreen(); process.exit(0); }
      if (key.name === 'return')    { process.stdout.write('\n'); cleanup(); resolve(text); }
      else if (key.name === 'escape')    { process.stdout.write('\n'); cleanup(); resolve(''); }
      else if (key.name === 'backspace') {
        if (text.length > 0) { text = text.slice(0, -1); process.stdout.write('\x1b[1D \x1b[1D'); }
      } else if (str && !key.ctrl && !key.meta) {
        text += str;
        process.stdout.write(str);
      }
    };

    process.stdin.on('keypress', onKey);
  });
}

// ── UI primitives ─────────────────────────────────────────────────────────────
// Panel width: clamp between 60 and 80 columns, leave 4 chars of breathing room
// on the sides so narrow terminals don't overflow the frame. Computed once at
// startup; if you resize the terminal mid-session and the layout looks off,
// closing the dashboard and re-opening will pick up the new size.
const W = Math.min(80, Math.max(60, (process.stdout.columns || 80) - 4));

function uiLeftPad() {
  return Math.max(0, Math.floor((cols() - W) / 2));
}

/** Right filler so `L + rowWidth + filler === cols()` for full-width green rows. */
function uiRightPad(L, rowWidth) {
  return Math.max(0, cols() - L - rowWidth);
}

function box(lines, title = '') {
  const L = uiLeftPad();
  const right = `${BG}${' '.repeat(uiRightPad(L, W))}${BG}${c.white}\n`;
  const titleLabel = title ? ` ${c.bright}${c.yellow}${title}${c.border} ` : '';
  const titleWidth = title ? title.length + 2 : 0;
  const titleLine = `${c.border}┌${titleLabel}${'─'.repeat(Math.max(0, W - titleWidth - 1))}┐${right}`;
  process.stdout.write(`${BG}${c.white}${' '.repeat(L)}${titleLine}`);
  lines.forEach(line => {
    const painted = line.replace(/\x1b\[0m/g, `\x1b[0m${BG}${c.white}`);
    const pad = Math.max(0, W - vw(painted) - 2);
    process.stdout.write(`${BG}${c.white}${' '.repeat(L)}${c.border}│${c.white} ${painted}${' '.repeat(pad)} ${c.border}│${right}`);
  });
  process.stdout.write(`${BG}${c.white}${' '.repeat(L)}${c.border}└${'─'.repeat(W - 2)}┘${right}`);
}

function sectionBar(title) {
  const L = uiLeftPad();
  const right = `${BG}${' '.repeat(uiRightPad(L, W))}${BG}${c.white}\n`;
  const label = ` ${c.bright}${c.yellow}${title}${c.border} `;
  const filler = '─'.repeat(Math.max(0, W - title.length - 2));
  process.stdout.write(`${BG}${c.white}${' '.repeat(L)}${c.border}├${label}${filler}┤${right}`);
}

// Pattern for the attachment marker we stamp on task lines via addDetailedNoteToTask.
const ATTACHED_NOTE_RE = /\s*📎\s*\[\[notes\/[^\]]+\]\]/g;

function formatTaskForDisplay(task) {
  // Strip our own metadata: the 📎 wikilinks (long & ugly) and the lead checkbox
  // glyph swap. We then re-append compact 💭N / 📎N indicators based on counts.
  let text = task.text.replace(ATTACHED_NOTE_RE, '');
  text = text.replace('- [ ]', '☐').replace('- [x]', '☑');
  const inline = task.notes?.inline || 0;
  const attached = task.notes?.attached || 0;
  const badges = [];
  if (inline > 0)   badges.push(`${c.cyan || c.yellow}💭${inline > 1 ? inline : ''}${c.reset}`);
  if (attached > 0) badges.push(`${c.cyan || c.yellow}📎${attached > 1 ? attached : ''}${c.reset}`);
  const badgeStr = badges.length ? ' ' + badges.join(' ') : '';
  return `${text}${badgeStr} ${c.dim}[${task.category}]`;
}

// One-line summary above the framed boxes: today's counts + daily learning
// topic. Trims the topic if the line would exceed the panel width.
function printDashboardStatusBar(tasks, dailyTopic) {
  const open = tasks.today.length + tasks.carryOver.length;
  const done = tasks.completed.length;
  let totalNotes = 0;
  for (const t of [...tasks.today, ...tasks.carryOver, ...tasks.completed]) {
    totalNotes += (t.notes?.inline || 0) + (t.notes?.attached || 0);
  }
  const segments = [
    `${c.yellow}☐ ${open} open${c.white}`,
    `${c.dim}☑ ${done} done${c.white}`,
  ];
  if (totalNotes > 0) segments.push(`${c.dim}💭 ${totalNotes}${c.white}`);
  if (dailyTopic && dailyTopic.topic) {
    segments.push(`${c.dim}📚 ${dailyTopic.topic}${c.white}`);
  }
  const joined = segments.join(`${c.dim}  ·  ${c.white}`);
  // Indent slightly so the bar visually sits over the framed boxes.
  const indent = ' '.repeat(uiLeftPad() + 2);
  // Trim if too long for the terminal.
  const stripped = stripAnsi(joined);
  const limit = (cols() || 80) - (uiLeftPad() + 4);
  if (stripped.length > limit) {
    // Cheap trim that preserves leading ANSI codes — drop trailing visible
    // characters until the printable text fits.
    let visible = '';
    let out = '';
    let i = 0;
    while (i < joined.length && visible.length < limit - 1) {
      if (joined[i] === '\x1b') {
        const m = joined.slice(i).match(/^\x1b\[[0-9;]*m/);
        if (m) { out += m[0]; i += m[0].length; continue; }
      }
      out += joined[i];
      visible += joined[i];
      i++;
    }
    console.log(`${indent}${out}…`);
  } else {
    console.log(`${indent}${joined}`);
  }
}

/** Truncate plain text to visual width (emoji = 2 cols), append … if cut. */
function truncatePlainToVw(plain, maxVw) {
  if (maxVw < 4) return '…';
  let out = '';
  let w = 0;
  for (const ch of plain) {
    const cw = ch.codePointAt(0) > 0x2e7f ? 2 : 1;
    if (w + cw > maxVw - 1) return `${out}…`;
    out += ch;
    w += cw;
  }
  return out;
}

/** How many lines the framed `select()` box uses (top border + choices + bottom border). */
function selectWidgetLineCount(choiceCount) {
  return choiceCount + 2;
}

/** Task *rows* (not section bars) that fit above the Actions menu for current terminal height. */
function computeAvailTaskContentLines(choiceCount, showCompleted) {
  const r = process.stdout.rows || 24;
  const topChrome = 4; // status + spacing
  const bars = 2 + (showCompleted ? 1 : 0);
  const selectH = selectWidgetLineCount(choiceCount);
  return Math.max(4, r - topChrome - selectH - bars);
}

function allocateTwo(avail, lenA, lenB) {
  if (avail < 1) return [0, 0];
  if (lenA === 0 && lenB === 0) return [0, 0];
  if (lenA === 0) return [0, Math.min(lenB, avail)];
  if (lenB === 0) return [Math.min(lenA, avail), 0];
  let a = Math.min(lenA, Math.floor(avail / 2));
  let b = Math.min(lenB, avail - a);
  let rem = avail - a - b;
  while (rem > 0) {
    if (a < lenA) {
      a++;
      rem--;
      continue;
    }
    if (b < lenB) {
      b++;
      rem--;
      continue;
    }
    break;
  }
  return [a, b];
}

function allocateThree(avail, la, lb, lc) {
  if (avail < 1) return [0, 0, 0];
  const tot = la + lb + lc;
  if (tot === 0) return [0, 0, 0];
  let a = Math.min(la, Math.floor((avail * la) / tot));
  let b = Math.min(lb, Math.floor((avail * lb) / tot));
  let c = Math.min(lc, avail - a - b);
  let rem = avail - a - b - c;
  const cap = [la, lb, lc];
  const arr = [a, b, c];
  let guard = 0;
  while (rem > 0 && guard < avail * 4) {
    let progressed = false;
    for (let j = 0; j < 3; j++) {
      if (rem <= 0) break;
      if (arr[j] < cap[j]) {
        arr[j]++;
        rem--;
        progressed = true;
      }
    }
    if (!progressed) break;
    guard++;
  }
  return arr;
}

/** Section bar + tasks (one row each, truncated); overflow line if capped. */
function printTaskSectionBlock(tasks, title, maxLines) {
  const L = uiLeftPad();
  const indent = `${' '.repeat(L + 2)}`;
  const n = tasks.length;
  const right = `${BG}${' '.repeat(uiRightPad(L, W))}${BG}${c.white}\n`;
  const t = title.trim();
  const label = ` ${c.bright}${c.yellow}${t}${c.border} `;
  const filler = '─'.repeat(Math.max(0, W - t.length - 4));
  const bar = `${c.border}├${label}${filler}┤`;
  process.stdout.write(`${BG}${c.white}${' '.repeat(L)}${bar}${right}`);

  if (n === 0) {
    console.log(`${indent}${c.dim}(none)`);
    return;
  }
  if (maxLines <= 0) {
    console.log(`${indent}${c.dim}(${n} task${n === 1 ? '' : 's'} — enlarge terminal height to preview)${c.reset}`);
    return;
  }

  const contentMaxVw = Math.max(24, cols() - L - 2 - 4 - 2);
  let shown = 0;
  for (let i = 0; i < n && shown < maxLines; i++) {
    const num = String(i + 1).padStart(2, ' ');
    const plain = stripAnsi(formatTaskForDisplay(tasks[i]));
    const truncated = truncatePlainToVw(plain, contentMaxVw);
    console.log(`${indent}${c.dim}${num}.${c.reset} ${truncated}`);
    shown++;
  }
  if (n > shown) {
    console.log(`${indent}${c.dim}… ${n - shown} more — taller terminal or Open task${c.reset}`);
  }
}

function printTodayDashboardTasks(tasks, showCompleted, actionChoiceCount) {
  const avail = computeAvailTaskContentLines(actionChoiceCount, showCompleted);
  const la = tasks.today.length;
  const lb = tasks.carryOver.length;
  const lc = tasks.completed.length;
  const todayTitle = ` TODAY — ${getTodayStr()} `;

  if (!showCompleted) {
    const [sa, sb] = allocateTwo(avail, la, lb);
    printTaskSectionBlock(tasks.today, todayTitle, sa);
    printTaskSectionBlock(tasks.carryOver, ' CARRY OVER ', sb);
  } else {
    const [sa, sb, sc] = allocateThree(avail, la, lb, lc);
    printTaskSectionBlock(tasks.today, todayTitle, sa);
    printTaskSectionBlock(tasks.carryOver, ' CARRY OVER ', sb);
    printTaskSectionBlock(tasks.completed, ' COMPLETED ', sc);
  }
}


// ── Data helpers ──────────────────────────────────────────────────────────────
const DATE_HEADER_RE = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), \w+ \d+, \d{4}$/;

function getTodayStr() {
  return new Date().toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });
}

function getWeekNumber(d) {
  d = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return [d.getUTCFullYear(), Math.ceil((((d - yearStart) / 86400000) + 1) / 7).toString().padStart(2, '0')];
}

// Count inline 💭 bullets that follow a task line (indented children before
// the next non-indented line). Also counts 📎 wikilinks present in the task
// line itself.
function noteCountsFor(lines, i, taskRawLine) {
  const attached = (taskRawLine.match(/📎\s*\[\[notes\/[^\]]+\]\]/g) || []).length;
  let inline = 0;
  for (let j = i + 1; j < lines.length; j++) {
    const raw = lines[j];
    if (!raw.startsWith(' ') && !raw.startsWith('\t')) break;
    if (raw.trim().startsWith('- 💭')) inline++;
  }
  return { inline, attached };
}

function scanTasks() {
  const todayStr = getTodayStr();
  // Triage stamps each task with [M/D/YYYY] using toLocaleDateString() — match
  // that exact format so we can tell "born today" from "moved here today by
  // carryOverTasks()".
  const todayPrefix = new Date().toLocaleDateString();
  const TASK_DATE_RE = /^-\s*\[\s\]\s*\[(\d{1,2}\/\d{1,2}\/\d{4})\]/;

  const results = { today: [], carryOver: [], completed: [] };
  ['tasks', 'ideas', 'learning', 'projects', 'health', 'people', 'resources', 'companies', 'jobs', 'goals', 'areas'].forEach(folder => {
    const folderPath = path.join(WIKI_DIR, folder);
    if (!fs.existsSync(folderPath)) return;
    fs.readdirSync(folderPath).filter(f => f.endsWith('.md')).forEach(file => {
      const filePath = path.join(folderPath, file);
      const lines = fs.readFileSync(filePath, 'utf8').split('\n');
      let dateHeader = null;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.startsWith('## ')) {
          const h = line.slice(3).trim();
          dateHeader = DATE_HEADER_RE.test(h) ? h : null;
        }
        const trimmed = line.trim();
        if (trimmed.startsWith('- [ ]') && trimmed !== '- [ ]') {
          const stampedDate = trimmed.match(TASK_DATE_RE)?.[1] || null;
          const inTodaySection = dateHeader === todayStr;
          const bornToday = !stampedDate || stampedDate === todayPrefix;
          const notes = noteCountsFor(lines, i, line);

          if (inTodaySection && bornToday) {
            results.today.push({ category: folder, text: trimmed, file: filePath, notes });
          } else if (inTodaySection || dateHeader) {
            results.carryOver.push({
              category: folder,
              date: stampedDate || dateHeader,
              text: trimmed,
              file: filePath,
              notes,
            });
          }
        }
        if (trimmed.startsWith('- [x]') && dateHeader === todayStr) {
          const notes = noteCountsFor(lines, i, line);
          results.completed.push({ category: folder, text: trimmed, file: filePath, notes });
        }
      }
    });
  });
  results.today = sortTasksNewestFirst(results.today);
  results.carryOver = sortTasksNewestFirst(results.carryOver);
  results.completed = sortTasksNewestFirst(results.completed);
  return results;
}

// Collapse adjacent duplicate date-section headers. Specifically: if the most
// recent non-blank line in the output is an identical `## <date>` header,
// drop the new one. Handles the "## Monday May 11" three-in-a-row case that
// piles up from earlier buggy triage runs.
function dedupAdjacentDateHeaders(lines) {
  const out = [];
  for (const line of lines) {
    const m = line.match(/^##\s+(.+?)\s*$/);
    if (m && DATE_HEADER_RE.test(m[1])) {
      let j = out.length - 1;
      while (j >= 0 && out[j].trim() === '') j--;
      if (j >= 0) {
        const prev = out[j].match(/^##\s+(.+?)\s*$/);
        if (prev && DATE_HEADER_RE.test(prev[1]) && prev[1] === m[1]) {
          continue; // same header, only whitespace between → skip duplicate
        }
      }
    }
    out.push(line);
  }
  return out;
}

// Move every `- [x]` line that's NOT under today's date header out of
// tasks/main-tasks.md into tasks/completed.md, preserving its original date
// section. Today's checked tasks stay visible until the next calendar day; the
// next time you open this dashboard, those `- [x]` lines move to completed.md
// so main-tasks does not grow with finished work forever.
function archiveCompletedTasks() {
  const todayStr = getTodayStr();
  const mainPath = path.join(WIKI_DIR, 'tasks', 'main-tasks.md');
  const archivePath = path.join(WIKI_DIR, 'tasks', 'completed.md');
  if (!fs.existsSync(mainPath)) return 0;

  const original = fs.readFileSync(mainPath, 'utf8');
  const lines = original.split('\n');

  // Partition: keep most lines; archive `- [x]` under non-today sections.
  const keep = [];
  const byDate = new Map(); // dateHeader (string) → array<bullet line>
  let dateHeader = null;
  for (const line of lines) {
    if (line.startsWith('## ')) {
      const h = line.slice(3).trim();
      dateHeader = DATE_HEADER_RE.test(h) ? h : null;
    }
    const trimmed = line.trim();
    const isOldCompleted = dateHeader &&
      dateHeader !== todayStr &&
      trimmed.startsWith('- [x]');
    if (isOldCompleted) {
      if (!byDate.has(dateHeader)) byDate.set(dateHeader, []);
      byDate.get(dateHeader).push(line);
    } else {
      keep.push(line);
    }
  }

  let total = 0;
  for (const items of byDate.values()) total += items.length;
  if (total === 0) return 0;

  // Load (or scaffold) completed.md.
  let archiveContent;
  if (fs.existsSync(archivePath)) {
    archiveContent = fs.readFileSync(archivePath, 'utf8');
  } else {
    const today = new Date().toISOString().split('T')[0];
    archiveContent =
      `---\ntitle: "Completed"\ntags: [tasks, completed]\ncreated: ${today}\n---\n\n` +
      `# Completed\n\n_Archive of completed tasks. Items move here automatically once they're no longer dated today._\n`;
  }

  // For each date bucket, ensure the section exists, then prepend items under
  // that header (newest at top of the section).
  for (const [header, items] of byDate) {
    const sectionHeader = `## ${header}`;

    // Skip items already verbatim present in the archive.
    const fresh = items.filter(l => !archiveContent.includes(l.trim()));
    if (fresh.length === 0) continue;

    const startIdx = archiveContent.indexOf(sectionHeader);
    if (startIdx === -1) {
      archiveContent = insertNewWeekdayDateSection(archiveContent, sectionHeader, fresh.join('\n'));
    } else {
      // Existing section: prepend under the header (newest archived lines first).
      const restStart = startIdx + sectionHeader.length;
      let endIdx = archiveContent.indexOf('\n## ', restStart);
      if (endIdx === -1) endIdx = archiveContent.length;
      let pos = restStart;
      while (pos < archiveContent.length && archiveContent[pos] === '\n') pos++;
      const before = archiveContent.slice(0, pos);
      const rest = archiveContent.slice(pos, endIdx);
      const tail = archiveContent.slice(endIdx);
      archiveContent = `${before}${fresh.join('\n')}\n${rest}${tail}`;
    }
    total += 0; // (already counted above)
  }

  // Heal any pre-existing duplicate date headers in either file before writing.
  const cleanedArchive = dedupAdjacentDateHeaders(archiveContent.split('\n')).join('\n');
  const cleanedMain = dedupAdjacentDateHeaders(keep).join('\n');
  fs.writeFileSync(archivePath, cleanedArchive);
  fs.writeFileSync(mainPath, cleanedMain);
  return total;
}

function carryOverTasks() {
  const todayStr = getTodayStr();
  let totalMoved = 0;
  ['tasks', 'ideas', 'learning', 'projects', 'health', 'people', 'resources', 'companies', 'jobs', 'goals', 'areas'].forEach(folder => {
    const folderPath = path.join(WIKI_DIR, folder);
    if (!fs.existsSync(folderPath)) return;
    fs.readdirSync(folderPath).filter(f => f.endsWith('.md')).forEach(file => {
      const filePath = path.join(folderPath, file);
      const original = fs.readFileSync(filePath, 'utf8');

      // First pass: scrub existing duplicate date headers, even when there
      // are no items to carry over. This heals files that got polluted by
      // earlier buggy triage runs.
      let lines = dedupAdjacentDateHeaders(original.split('\n'));

      let dateHeader = null;
      const toCarry = [], keepLines = [];
      lines.forEach(line => {
        if (line.startsWith('## ')) {
          const h = line.slice(3).trim();
          dateHeader = DATE_HEADER_RE.test(h) ? h : null;
        }
        const isPast = dateHeader && dateHeader !== todayStr &&
          line.trim().startsWith('- [ ]') && line.trim() !== '- [ ]';
        if (isPast) toCarry.push(line); else keepLines.push(line);
      });

      if (toCarry.length === 0) {
        // Still write back if dedup changed anything.
        const cleaned = lines.join('\n');
        if (cleaned !== original) fs.writeFileSync(filePath, cleaned);
        return;
      }

      const todayHeader = `## ${todayStr}`;
      if (!keepLines.some(l => l.trim() === todayHeader)) {
        let insertH = -1;
        for (let i = 0; i < keepLines.length; i++) {
          if (!keepLines[i].startsWith('## ')) continue;
          const h = keepLines[i].slice(3).trim();
          if (DATE_HEADER_RE.test(h)) {
            insertH = i;
            break;
          }
        }
        if (insertH === -1) keepLines.push('', todayHeader, '');
        else keepLines.splice(insertH, 0, '', todayHeader, '');
      }
      const at = keepLines.findIndex(l => l.trim() === todayHeader) + 1;
      keepLines.splice(at, 0, ...[...toCarry].reverse());

      // Final dedup in case the splice put two today-headers next to each
      // other.
      const cleaned = dedupAdjacentDateHeaders(keepLines).join('\n');
      fs.writeFileSync(filePath, cleaned);
      totalMoved += toCarry.length;
    });
  });
  return totalMoved;
}

// Re-read the task's source file and parse a fresh snapshot of its inline
// notes (indented "- 💭 …" bullets directly under the task line) and any
// attached notebook files (📎 [[notes/slug]] markers in the task line itself).
// Returns null if the task can no longer be located.
function getTaskDetail(task) {
  const lines = fs.readFileSync(task.file, 'utf8').split('\n');
  const idx = findTaskLineIndex(lines, task.text);
  if (idx === -1) return null;
  const currentLine = lines[idx];

  // Inline notes: walk forward collecting "  - 💭 …" bullets and any
  // 4+ space continuation lines that belong to them. Stop on the next
  // top-level line (no leading indent) or another task line.
  const inline = [];
  let i = idx + 1;
  while (i < lines.length) {
    const raw = lines[i];
    if (/^\s*- 💭/.test(raw)) {
      const bulletIndent = raw.match(/^(\s*)/)[1].length;
      const headerText = raw.replace(/^\s*- 💭\s*/, '').trim();
      const cont = [];
      let j = i + 1;
      while (j < lines.length) {
        const next = lines[j];
        if (!next.trim()) break;
        const nextIndent = next.match(/^(\s*)/)[1].length;
        if (nextIndent <= bulletIndent) break;
        if (/^\s*- 💭/.test(next)) break;
        cont.push(next.trim());
        j++;
      }
      inline.push({ startLine: i, endLine: j - 1, header: headerText, continuation: cont });
      i = j;
      continue;
    }
    // Blank line is OK between inline notes — keep walking.
    if (raw.trim() === '') { i++; continue; }
    // Non-indented, non-blank line means we've left the task's note block.
    if (!raw.startsWith(' ') && !raw.startsWith('\t')) break;
    // Indented line that isn't a 💭 bullet — skip; could be another nested
    // structure we don't manage.
    i++;
  }

  // Attached notes: extract slugs from 📎 [[notes/slug]] markers.
  const attached = [];
  const attachRe = /📎\s*\[\[notes\/([^\]]+)\]\]/g;
  let m;
  while ((m = attachRe.exec(currentLine)) !== null) {
    const slug = m[1];
    const filePath = path.join(NOTEBOOK_DIR, `${slug}.md`);
    attached.push({ slug, filePath, exists: fs.existsSync(filePath) });
  }

  return { line: currentLine, lineIndex: idx, inline, attached };
}

// Delete the inline note at `noteIndex` (from getTaskDetail().inline) including
// any continuation lines that belong to it.
function removeInlineNote(task, noteIndex) {
  const detail = getTaskDetail(task);
  if (!detail) return false;
  const note = detail.inline[noteIndex];
  if (!note) return false;
  const lines = fs.readFileSync(task.file, 'utf8').split('\n');
  // Splice the range [startLine, endLine] inclusive.
  lines.splice(note.startLine, note.endLine - note.startLine + 1);
  fs.writeFileSync(task.file, lines.join('\n'));
  return true;
}

function markTaskComplete(task) {
  try {
    const lines = fs.readFileSync(task.file, 'utf8').split('\n');
    const idx = lines.findIndex(l => l.trim() === task.text);
    if (idx === -1) { console.log(`${c.yellow}⚠ Task not found`); return false; }
    lines[idx] = lines[idx].replace('- [ ]', '- [x]');
    fs.writeFileSync(task.file, lines.join('\n'));
    console.log(`${c.green}✓ Done!`);
    return true;
  } catch (e) {
    console.log(`${c.red}Error: ${e.message}`);
    return false;
  }
}

function runTriageInBackground() {
  const script = path.join(__dirname, 'triage-agent.js');
  const env = { ...process.env, ...loadRepoEnv(__dirname) };
  const child = spawn(process.execPath, [script], {
    env,
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
}

function runNotebookTriageInBackground(notePath) {
  const script = path.join(__dirname, 'triage-agent.js');
  const env = { ...process.env, ...loadRepoEnv(__dirname) };
  const child = spawn(process.execPath, [script, '--notebook', notePath], {
    env,
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
}

function sendMessageToLog(message) {
  const todayStr = getTodayStr();
  const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  let content = fs.existsSync(LOG_PATH) ? fs.readFileSync(LOG_PATH, 'utf8')
  : `---\ntitle: "Log"\ntags: [meta, log]\ncreated: 2026-05-10\n---\n\n# Daily Log\n\n`;
  const sectionHeader = `## ${todayStr}`;
  const entry = `- [${timeStr}] ${message}`;
  if (!content.includes(entry)) {
    content = prependAfterH2InString(content, sectionHeader, entry);
    fs.writeFileSync(LOG_PATH, content);
    console.log(`${c.green}✓ Saved!`);
    runTriageInBackground();
  }
}

function initNotebookDir() {
  if (!fs.existsSync(NOTEBOOK_DIR)) {
    fs.mkdirSync(NOTEBOOK_DIR, { recursive: true });
  }
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** Local timestamp for filenames: YYYY-MM-DD-HH-MM-SS (no ISO `T`). */
function localTimestampForFilename(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}-${pad2(d.getHours())}-${pad2(d.getMinutes())}-${pad2(d.getSeconds())}`;
}

function createNoteFile(title, content) {
  initNotebookDir();
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const timestamp = localTimestampForFilename();
  const filename = `${timestamp}-${slug}.md`;
  const filePath = path.join(NOTEBOOK_DIR, filename);

  const noteContent = `---
title: "${title}"
tags: [note, notebook]
created: ${new Date().toISOString().split('T')[0]}
---

${content}

`;

  fs.writeFileSync(filePath, noteContent);
  runNotebookTriageInBackground(filePath);
  return filePath;
}

// ── Note attachment to tasks ──────────────────────────────────────────────────
// Two flavors:
//   Quick    → an indented `- 💭 <ts> — <text>` bullet directly under the task
//              line in the same markdown file. No new files; notes travel with
//              the task.
//   Detailed → a full markdown file under wiki/notes/, plus a `📎 [[notes/X]]`
//              marker appended to the task line so the task is discoverable
//              from the note and vice versa.

function relWikiPath(absFilePath) {
  return path
    .relative(WIKI_DIR, absFilePath)
    .replace(/\\/g, '/')
    .replace(/\.md$/, '');
}

function stripTaskMetadata(taskText) {
  // Turn "- [ ] [5/12/2026] BTO paperwork 📎 [[notes/foo]]" into "BTO paperwork".
  return taskText
    .replace(/^- \[[\sxX]\]\s*/, '')
    .replace(/\[\d{1,2}\/\d{1,2}\/\d{4}\]\s*/, '')
    .replace(/\s*📎\s*\[\[[^\]]+\]\]/g, '')
    .trim();
}

function findTaskLineIndex(lines, taskLineText) {
  const target = taskLineText.trim();
  let idx = lines.findIndex(l => l.trim() === target);
  if (idx !== -1) return idx;
  // Fall back to matching by the cleaned task body — handles cases where the
  // line picked up a 📎 marker between when we read it and now.
  const targetCore = stripTaskMetadata(target);
  if (!targetCore) return -1;
  idx = lines.findIndex(l => l.trim().startsWith('- [') && stripTaskMetadata(l.trim()) === targetCore);
  return idx;
}

function addQuickNoteToTask(task, noteText) {
  const lines = fs.readFileSync(task.file, 'utf8').split('\n');
  const idx = findTaskLineIndex(lines, task.text);
  if (idx === -1) {
    console.log(`${c.red}✗ Couldn't find that task line — note not added`);
    return false;
  }
  const stamp = new Date().toLocaleString('en-US', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const parts = noteText.split('\n').map(s => s.trim()).filter(Boolean);
  if (parts.length === 0) return false;
  const bullets = parts.map((p, i) =>
    i === 0 ? `  - 💭 ${stamp} — ${p}` : `    ${p}`
  );
  lines.splice(idx + 1, 0, ...bullets);
  fs.writeFileSync(task.file, lines.join('\n'));
  console.log(`${c.green}✓ Quick note attached inline`);
  return true;
}

function addDetailedNoteToTask(task, noteText) {
  initNotebookDir();
  const taskRel = relWikiPath(task.file);
  const taskBody = stripTaskMetadata(task.text) || 'task-note';
  const slugBase = taskBody.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'task-note';
  const stamp = localTimestampForFilename();
  const filename = `${stamp}-${slugBase}.md`;
  const noteSlug = filename.replace(/\.md$/, '');
  const filePath = path.join(NOTEBOOK_DIR, filename);

  const content = `---
title: "Note: ${taskBody.slice(0, 60)}"
tags: [note, task-attachment]
created: ${new Date().toISOString().split('T')[0]}
task: "[[${taskRel}]]"
---

# Note for [[${taskRel}]]

> Re: \`${taskBody.slice(0, 80)}\`

${noteText}
`;

  fs.writeFileSync(filePath, content);

  // Stamp the task line with a discoverable marker.
  const lines = fs.readFileSync(task.file, 'utf8').split('\n');
  const idx = findTaskLineIndex(lines, task.text);
  const marker = `📎 [[notes/${noteSlug}]]`;
  if (idx !== -1 && !lines[idx].includes(marker)) {
    lines[idx] = lines[idx].replace(/\s*$/, '') + ' ' + marker;
    fs.writeFileSync(task.file, lines.join('\n'));
  }

  console.log(`${c.green}✓ Detailed note → wiki/notes/${filename}`);
  return filePath;
}

function addToNotebook(text, title = 'Quick Note') {
  initNotebookDir();
  const timestamp = new Date().toLocaleString();
  const content = `## Note\n\n**Created:** ${timestamp}\n\n${text}`;

  const filePath = createNoteFile(title, content);
  console.log(`${c.green}✓ Note saved!`);
  return filePath;
}

function parseNoteFile(absPath) {
  const raw = fs.readFileSync(absPath, 'utf8');
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!m) return { front: '', body: raw, raw };
  return { front: m[1], body: m[2], raw };
}

function bumpNoteUpdatedInFrontmatter(absPath) {
  const { front, body } = parseNoteFile(absPath);
  if (!front) return;
  const updated = new Date().toISOString().split('T')[0];
  let f = front.replace(/\r\n/g, '\n').trimEnd();
  if (/^\s*updated:/m.test(f)) f = f.replace(/^\s*updated:\s*.*$/m, `updated: ${updated}`);
  else f += `\nupdated: ${updated}`;
  fs.writeFileSync(absPath, `---\n${f}\n---\n${body}`);
}

function listNotes() {
  initNotebookDir();
  if (!fs.existsSync(NOTEBOOK_DIR)) return [];

  const files = fs.readdirSync(NOTEBOOK_DIR)
    .filter(f => f.endsWith('.md'))
    .sort()
    .reverse();

  return files.map(file => {
    const filePath = path.join(NOTEBOOK_DIR, file);
    const content = fs.readFileSync(filePath, 'utf8');
    const titleMatch = content.match(/title:\s*"(.*)"/) || content.match(/title:\s*'(.*)'/);
    const tagsMatch = content.match(/tags:\s*\[(.*)\]/);
    return {
      file: filePath,
      title: titleMatch ? titleMatch[1] : file,
      tags: tagsMatch ? tagsMatch[1] : '',
      created: file.slice(0, 19).replace('T', ' ')
    };
  });
}

async function editNoteInUIScreen(filePath) {
  const { front, body } = parseNoteFile(filePath);
  if (!front) {
    clearScreen();
    console.log(`${c.yellow}⚠ This file has no YAML frontmatter — fix it in Obsidian or an editor.`);
    await new Promise(r => setTimeout(r, 1600));
    return;
  }

  const titleMatch = front.match(/^title:\s*"(.*)"/m) || front.match(/^title:\s*'(.*)'/m);
  const oldTitle = titleMatch ? titleMatch[1].replace(/\\"/g, '"') : path.basename(filePath, '.md');

  clearScreen();
  const titleIn = await input('Title — leave empty to keep the current name');
  const newTitle = titleIn.trim() ? titleIn.trim() : oldTitle;
  let newFront = front;
  if (newTitle !== oldTitle) {
    const escaped = escapeNoteTitleForYaml(newTitle);
    if (/^title:\s*"/m.test(front)) {
      newFront = front.replace(/^title:\s*"[^"]*"/m, `title: "${escaped}"`);
    } else if (/^title:\s*'/m.test(front)) {
      newFront = front.replace(/^title:\s*'[^']*'/m, `title: "${escaped}"`);
    } else {
      newFront = front.replace(/^title:\s*.+$/m, `title: "${escaped}"`);
    }
  }

  const initialBody = body.replace(/\r\n/g, '\n').replace(/\n$/, '');
  const edited = await inputMultiline('Write or change your note below.', initialBody);
  if (edited === null) return;

  fs.writeFileSync(filePath, `---\n${newFront.trim()}\n---\n${edited}\n`);
  bumpNoteUpdatedInFrontmatter(filePath);
  clearScreen();
  console.log(`${c.green}✓ Note saved`);
  await new Promise(r => setTimeout(r, 600));
}

async function pickNoteIndex(message, notes) {
  if (notes.length === 0) return null;
  const choice = await select(
    message,
    notes.map((n, i) => ({
      title: `${n.title} · ${n.created}`.slice(0, 68),
      value: i,
    }))
  );
  return choice === null ? null : choice;
}

// Detail view for a single task: shows full text, inline notes, attached notes,
// and offers an action menu to add notes, mark complete, delete notes, or open
// attached files. Re-fetches the task from disk on every loop iteration so the
// rendered state always matches what's actually on disk.
async function taskDetailScreen(task) {
  while (true) {
    const detail = getTaskDetail(task);
    if (!detail) {
      clearScreen();
      const pad = ' '.repeat(uiLeftPad() + 2);
      console.log(`${pad}${c.yellow}⚠ That task no longer exists in ${path.relative(WIKI_DIR, task.file)}`);
      await new Promise(r => setTimeout(r, 1100));
      return;
    }

    clearScreen();
    const L = uiLeftPad();
    const right = `${BG}${' '.repeat(uiRightPad(L, W))}${BG}${c.white}\n`;
    const left = `${BG}${c.white}${' '.repeat(L)}`;
    const border = '─'.repeat(W - 2);
    const label = ` ${c.bright}${c.yellow}Task${c.border} `;
    const filler = '─'.repeat(Math.max(0, W - 6 - 2));
    process.stdout.write(`${left}${c.border}┌${label}${filler}┐${right}`);

    const body = stripTaskMetadata(detail.line);
    const rel = path.relative(WIKI_DIR, task.file);
    const headerLine = `  ${body}`;
    const metaLine   = `  ${c.dim}${rel} · ${task.category}${c.white}`;
    process.stdout.write(`${left}${c.border}│${c.bright}${headerLine}${' '.repeat(Math.max(0, W - vw(headerLine) - 2))}${c.border}│${right}`);
    process.stdout.write(`${left}${c.border}│${metaLine}${' '.repeat(Math.max(0, W - vw(stripAnsi(metaLine)) - 2))}${c.border}│${right}`);

    // Inline notes section
    if (detail.inline.length > 0) {
      const sectionHeader = `  ${c.yellow}💭 Inline notes${c.white}`;
      process.stdout.write(`${left}${c.border}│${' '.repeat(W - 2)}${c.border}│${right}`);
      process.stdout.write(`${left}${c.border}│${sectionHeader}${' '.repeat(Math.max(0, W - vw(stripAnsi(sectionHeader)) - 2))}${c.border}│${right}`);
      detail.inline.forEach((n, i) => {
        const num = `${c.dim}${String(i + 1).padStart(2, ' ')}.${c.white}`;
        const line = `  ${num} ${n.header}`;
        process.stdout.write(`${left}${c.border}│${line}${' '.repeat(Math.max(0, W - vw(stripAnsi(line)) - 2))}${c.border}│${right}`);
        n.continuation.forEach(ct => {
          const cline = `       ${c.dim}${ct}${c.white}`;
          process.stdout.write(`${left}${c.border}│${cline}${' '.repeat(Math.max(0, W - vw(stripAnsi(cline)) - 2))}${c.border}│${right}`);
        });
      });
    }

    // Attached notes section
    if (detail.attached.length > 0) {
      const sectionHeader = `  ${c.yellow}📎 Attached notes${c.white}`;
      process.stdout.write(`${left}${c.border}│${' '.repeat(W - 2)}${c.border}│${right}`);
      process.stdout.write(`${left}${c.border}│${sectionHeader}${' '.repeat(Math.max(0, W - vw(stripAnsi(sectionHeader)) - 2))}${c.border}│${right}`);
      detail.attached.forEach((a, i) => {
        const num = `${c.dim}${String(i + 1).padStart(2, ' ')}.${c.white}`;
        const flag = a.exists ? '' : ` ${c.red}(missing)${c.white}`;
        const line = `  ${num} ${a.slug}${flag}`;
        process.stdout.write(`${left}${c.border}│${line}${' '.repeat(Math.max(0, W - vw(stripAnsi(line)) - 2))}${c.border}│${right}`);
      });
    }

    if (detail.inline.length === 0 && detail.attached.length === 0) {
      const empty = `  ${c.dim}(no notes yet — add one below)${c.white}`;
      process.stdout.write(`${left}${c.border}│${' '.repeat(W - 2)}${c.border}│${right}`);
      process.stdout.write(`${left}${c.border}│${empty}${' '.repeat(Math.max(0, W - vw(stripAnsi(empty)) - 2))}${c.border}│${right}`);
    }

    process.stdout.write(`${left}${c.border}└${border}┘${right}`);

    const actions = [
      { title: 'Add quick note (inline 💭)',     value: 'quick' },
      { title: 'Add detailed note (file 📎)',    value: 'detailed' },
    ];
    if (detail.attached.some(a => a.exists)) actions.push({ title: 'Open an attached note', value: 'open' });
    if (detail.inline.length > 0)            actions.push({ title: 'Delete an inline note', value: 'rm-inline' });
    actions.push({ title: 'Mark complete', value: 'done' });
    actions.push({ title: 'Back', value: 'back' });

    const choice = await select('Actions', actions);
    if (choice === 'back' || choice === null) return;

    if (choice === 'quick') {
      clearScreen();
      const text = await inputMultiline('Quick note (Esc=cancel, Ctrl-D=save)');
      if (text && text.trim()) addQuickNoteToTask(task, text.trim());
      await new Promise(r => setTimeout(r, 500));
    } else if (choice === 'detailed') {
      clearScreen();
      const note = await inputMultiline('Detailed note (Esc=cancel, Ctrl-D=save)');
      if (note && note.trim()) addDetailedNoteToTask(task, note.trim());
      await new Promise(r => setTimeout(r, 500));
    } else if (choice === 'open') {
      const available = detail.attached.filter(a => a.exists);
      const pick = await select('Which note?', available.map((a, i) => ({ title: a.slug, value: i })));
      if (pick !== null && available[pick]) {
        await viewNoteScreen(available[pick].filePath);
      }
    } else if (choice === 'rm-inline') {
      const pick = await select('Delete which note?',
        detail.inline.map((n, i) => ({ title: `${i + 1}. ${n.header.slice(0, 60)}`, value: i })));
      if (pick !== null) {
        if (removeInlineNote(task, pick)) {
          console.log(`${c.green}✓ Note removed`);
        } else {
          console.log(`${c.red}✗ Couldn't remove note`);
        }
        await new Promise(r => setTimeout(r, 600));
      }
    } else if (choice === 'done') {
      if (markTaskComplete(task)) {
        await new Promise(r => setTimeout(r, 700));
        return;
      }
    }
  }
}

async function viewNoteScreen(notePath) {
  const { front, body } = parseNoteFile(notePath);
  const titleMatch = front.match(/^title:\s*"(.*)"/m) || front.match(/^title:\s*'(.*)'/m);
  const title = titleMatch ? titleMatch[1] : path.basename(notePath, '.md');

  process.stdout.write('\x1b[?1049l');
  process.stdout.write('\x1b[?25h');
  _rawLog(`\n${c.bright}${title}${c.reset}\n${c.dim}${path.relative(WIKI_DIR, notePath)}${c.reset}\n`);
  _rawLog('─'.repeat(Math.min(cols(), 72)));
  body.trimEnd().split('\n').forEach(line => _rawLog(line));
  _rawLog('');
  await input('Press Enter to return');
  process.stdout.write('\x1b[?1049h');
}

function viewNotebook(maxList = 5) {
  initNotebookDir();
  const notes = listNotes();

  clearScreen();

  const L = uiLeftPad();
  const right = `${BG}${' '.repeat(uiRightPad(L, W))}${BG}${c.white}\n`;
  const left = `${BG}${c.white}${' '.repeat(L)}`;
  const border = '─'.repeat(W - 2);
  const title = ' NOTEBOOK ';
  const label = ` ${c.bright}${c.yellow}Notebook${c.border} `;
  const filler = '─'.repeat(Math.max(0, W - 10 - 2));
  process.stdout.write(`${left}${c.border}┌${label}${filler}┐${right}`);

  if (notes.length === 0) {
    const emptyMsg = '  (empty — add your first note)';
    const pad = Math.max(0, W - vw(emptyMsg) - 2);
    process.stdout.write(`${left}${c.border}│${c.dim}${emptyMsg}${' '.repeat(pad)}${c.border}│${right}`);
  } else {
    const limit = Math.max(1, Math.min(20, maxList));
    notes.slice(0, limit).forEach((note, idx) => {
      const num = `${c.dim}${String(idx + 1).padStart(2, ' ')}.${c.white}`;
      const inner = ` ${num} ${note.title}`;
      const pad = Math.max(0, W - vw(inner) - 2);
      process.stdout.write(`${left}${c.border}│${c.white}${inner}${' '.repeat(pad)}${c.border}│${right}`);
    });
    if (notes.length > limit) {
      const more = `  … +${notes.length - limit} more`;
      const pad = Math.max(0, W - vw(more) - 2);
      process.stdout.write(`${left}${c.border}│${c.dim}${more}${' '.repeat(pad)}${c.border}│${right}`);
    }
  }

  process.stdout.write(`${left}${c.border}└${border}┘${right}`);
}

async function notebookScreen() {
  initNotebookDir();
  let listLimit = 5;

  while (true) {
    viewNotebook(listLimit);

    const action = await select('Actions', [
      { title: 'Add note', value: 'add' },
      { title: 'View note', value: 'view' },
      { title: 'Edit note', value: 'edit' },
      {
        title: listLimit >= 20 ? 'Show fewer notes (5)' : `Show more notes (${Math.min(20, listLimit + 5)})`,
        value: 'toggle-more',
      },
      { title: 'Attach note to task', value: 'attach' },
      { title: 'Back to menu', value: 'back' },
    ]);

    if (action === 'back' || action === null) return;

    if (action === 'toggle-more') {
      listLimit = listLimit >= 20 ? 5 : Math.min(20, listLimit + 5);
      continue;
    }

    if (action === 'view' || action === 'edit') {
      const notes = listNotes();
      if (notes.length === 0) {
        clearScreen();
        console.log(`${c.yellow}⚠ No notes yet`);
        await new Promise(r => setTimeout(r, 1200));
        continue;
      }
      const idx = await pickNoteIndex(action === 'view' ? 'View which note?' : 'Edit which note?', notes);
      if (idx === null) continue;
      const n = notes[idx];
      if (action === 'view') {
        await viewNoteScreen(n.file);
        clearScreen();
      } else {
        await editNoteInUIScreen(n.file);
      }
      continue;
    }

    if (action === 'add') {
      clearScreen();
      const title = await input('Note title');
      if (!title) continue;

      clearScreen();
      const note = await inputMultiline('Add your note below. Use Enter or Tab to start a new line.');
      if (note !== null && note.trim() !== '') {
        addToNotebook(note, title);
        await new Promise(r => setTimeout(r, 700));
      }
    } else if (action === 'attach') {
      const tasks = scanTasks();
      const allTasks = [...tasks.today, ...tasks.carryOver];

      if (allTasks.length === 0) {
        clearScreen();
        console.log(`${c.yellow}⚠ No tasks to attach notes to`);
        await new Promise(r => setTimeout(r, 1500));
        continue;
      }

      const taskIndex = await select('Select task to attach note to',
        allTasks.map((t, i) => ({
          title: `${t.text.replace('- [ ]', '☐').substring(0, 50)} [${t.category}]`,
          value: i,
        }))
      );
      if (taskIndex === null) continue;
      const chosenTask = allTasks[taskIndex];

      clearScreen();
      const noteType = await select('What kind of note?', [
        { title: 'Quick — single line, stays inline under the task', value: 'quick' },
        { title: 'Detailed — full markdown file linked back to the task', value: 'detailed' },
        { title: 'Cancel', value: 'cancel' },
      ]);
      if (noteType === null || noteType === 'cancel') continue;

      if (noteType === 'quick') {
        clearScreen();
        const text = await input('Quick note (one line)');
        if (text && text.trim()) {
          addQuickNoteToTask(chosenTask, text.trim());
          await new Promise(r => setTimeout(r, 700));
        }
      } else {
        clearScreen();
        const note = await inputMultiline('Detailed note — Enter/Tab for new lines, Ctrl+O to save.');
        if (note !== null && note.trim() !== '') {
          addDetailedNoteToTask(chosenTask, note);
          await new Promise(r => setTimeout(r, 700));
        }
      }
    }
  }
}

// ── Daily Learning ────────────────────────────────────────────────────────────
const DAILY_LEARNING_FILE = path.join(WIKI_DIR, 'daily-learning.md');

function getDailyTopic() {
  if (!fs.existsSync(DAILY_LEARNING_FILE)) {
    return {
      topic: 'No topic generated yet',
      description: 'Run: node scripts/generate-daily-learning.js'
    };
  }

  try {
    const content = fs.readFileSync(DAILY_LEARNING_FILE, 'utf8');
    const topicMatch = content.match(/## Today's Topic: (.*)/);
    const descMatch = content.match(/### Today's Topic: .*?\n\n([\s\S]*?)(?:\n\n\*\*Source|\*\*Related|$)/);

    return {
      topic: topicMatch ? topicMatch[1] : 'No topic found',
      description: descMatch ? descMatch[1].trim().split('\n')[0].slice(0, 80) : ''
    };
  } catch (e) {
    return {
      topic: 'Error reading topic',
      description: e.message
    };
  }
}

// ── Screens ───────────────────────────────────────────────────────────────────
function printHomeScreen() {
  clearScreen();
  const L = uiLeftPad();
  const inner = W - 2;
  const bannerTitle = '1% Better Everyday';
  const titlePad = Math.max(0, inner - 2 - bannerTitle.length);
  const logo = `${c.border}┌${'─'.repeat(inner)}┐`;
  const logo2 = `${c.border}│  ${c.bright}${c.white}${bannerTitle}${c.reset}${c.border}${' '.repeat(titlePad)}│`;
  const logo3 = `${c.border}└${'─'.repeat(inner)}┘`;

  const [year, weekNum] = getWeekNumber(new Date());
  const { topic, description } = getDailyTopic();

  const textInset = '   ';

  const dateLine = `${c.dim}Date${c.white}  ${getTodayStr()}`;
  const weekLine = `${c.dim}Week${c.white}  ${weekNum}, ${year}`;
  const learnLabel = `${c.dim}Learn`;

  const maxWidth = W - 6;
  const topicTrim = topic.trim();
  const topicForWrap = /^📚/.test(topicTrim) ? topicTrim : `📚 ${topicTrim}`;
  const wrappedTopic = [];
  let curLine = '';
  const topicWords = topicForWrap.split(/\s+/);

  topicWords.forEach((word, i) => {
    const sep = i === 0 ? '' : ' ';
    const next = curLine === '' ? word : curLine + sep + word;
    if (curLine !== '' && next.length > maxWidth) {
      wrappedTopic.push(curLine);
      curLine = word;
    } else {
      curLine = next;
    }
  });
  if (curLine) wrappedTopic.push(curLine);

  const blankRow = () => {
    process.stdout.write(`${BG}${' '.repeat(cols())}${BG}${c.white}\n`);
  };

  const writeRow = (content) => {
    if (content === '') {
      blankRow();
      return;
    }
    const painted = content.replace(/\x1b\[0m/g, `\x1b[0m${BG}${c.white}`);
    const v = vw(painted);
    const rp = Math.max(0, cols() - L - v);
    process.stdout.write(`${BG}${c.white}${' '.repeat(L)}${painted}${BG}${' '.repeat(rp)}${BG}${c.white}\n`);
  };

  const lines = [
    '',
    logo,
    logo2,
    logo3,
    '',
    `${textInset}${dateLine}   ${weekLine}`,
    '',
    `${textInset}${learnLabel}`,
    ...wrappedTopic.map(l => `${textInset}${c.white}${l}`),
  ];

  if (description) {
    const wrappedDesc = description.length > maxWidth - 2 ? description.slice(0, maxWidth - 5) + '...' : description;
    lines.push(`${textInset}${c.dim}${wrappedDesc}`);
  }

  lines.forEach(line => writeRow(line));
}

async function mainMenu() {
  while (true) {
    printHomeScreen();
    const action = await select('Menu', [
      { title: 'Today Dashboard', value: 'today' },
      { title: 'Notebook', value: 'notebook' },
      { title: 'Weekly Review', value: 'weekly' },
      { title: 'Exit', value: 'quit' },
    ]);
    if (action === 'today') await todayDashboard();
    else if (action === 'notebook') await notebookScreen();
    else if (action === 'weekly') await weeklyReview();
    else { clearScreen(); process.exit(0); }
  }
}

async function todayDashboard() {
  const moved = carryOverTasks();
  const archived = archiveCompletedTasks();
  if (moved > 0 || archived > 0) {
    clearScreen();
    const pad = ' '.repeat(uiLeftPad() + 2);
    if (moved > 0)
      console.log(`${pad}${c.yellow}↩ Carried over ${moved} task${moved === 1 ? '' : 's'} to today`);
    if (archived > 0)
      console.log(`${pad}${c.dim}🗃 Archived ${archived} completed task${archived === 1 ? '' : 's'} → tasks/completed.md`);
    await new Promise(r => setTimeout(r, 900));
  }

  /** When false, completed tasks are not listed (toggle from Actions). */
  let showCompleted = false;

  while (true) {
    const tasks = scanTasks();
    const allTasks = [...tasks.today, ...tasks.carryOver];

    const mainActions = [
      {
        title: showCompleted ? 'Hide completed tasks' : `Show completed (${tasks.completed.length})`,
        value: 'toggle-completed',
      },
      { title: 'Open task (view notes / edit)', value: 'open' },
      { title: 'Mark task complete', value: 'mark' },
      { title: 'Send message to log', value: 'message' },
      { title: 'Refresh', value: 'refresh' },
      { title: 'Back to menu', value: 'back' },
    ];

    clearScreen();
    printDashboardStatusBar(tasks, getDailyTopic());
    console.log('');
    printTodayDashboardTasks(tasks, showCompleted, mainActions.length);
    if (allTasks.length === 0) {
      console.log(`${' '.repeat(uiLeftPad() + 2)}${c.dim}No open tasks for today / carry over.`);
    }

    const action = await select('Actions', mainActions);

    if (action === 'back' || action === null) return;
    if (action === 'toggle-completed') {
      showCompleted = !showCompleted;
      continue;
    }

    if (action === 'open' && allTasks.length > 0) {
      const pick = await select(
        'Which task?',
        allTasks.map((t, i) => ({
          title: `${stripTaskMetadata(t.text).slice(0, 58) || '(empty)'} [${t.category}]`,
          value: i,
        })),
      );
      if (pick !== null && allTasks[pick]) {
        await taskDetailScreen(allTasks[pick]);
      }
    } else if (action === 'mark' && allTasks.length > 0) {
      const selected = await multiSelect(
        'Select tasks to complete',
        allTasks.map((t, i) => ({
          title: `${t.text.replace('- [ ]', '☐').substring(0, 58)} [${t.category}]`,
          value: i,
        })),
      );
      if (selected && selected.length > 0) {
        let done = 0;
        for (const idx of selected) {
          if (markTaskComplete(allTasks[idx])) done++;
        }
        console.log(`${c.green}✓ Completed ${done} task${done === 1 ? '' : 's'}.`);
        await new Promise(r => setTimeout(r, 900));
      }
    } else if (action === 'message') {
      clearScreen();
      const message = await input('Message to log');
      if (message) sendMessageToLog(message);
      await new Promise(r => setTimeout(r, 700));
    }
    // 'refresh' falls through — loop redraws the dashboard
  }
}

async function weeklyReview() {
  const [year, weekNum] = getWeekNumber(new Date());
  const weekFile = path.join(REVIEWS_DIR, `${year}-W${weekNum}.md`);

  /** Non-empty markdown body after YAML frontmatter, or null if missing/empty. */
  function readWeekDisplayBody() {
    if (!fs.existsSync(weekFile)) return null;
    let content = fs.readFileSync(weekFile, 'utf8');
    if (content.startsWith('---')) {
      const end = content.indexOf('---', 3);
      if (end !== -1) content = content.slice(end + 3).trimStart();
    }
    const body = content.trimEnd();
    return body.length > 0 ? body : null;
  }

  function runWeeklyGeneration() {
    clearScreen();
    console.log(`${' '.repeat(uiLeftPad() + 2)}${c.dim}Generating Week ${weekNum} summary…`);
    try {
      execSync(`node "${path.join(__dirname, 'weekly-summary.js')}"`, { stdio: 'pipe' });
      return true;
    } catch (_) {
      return false;
    }
  }

  // Run the generator only once per dashboard session; returning from the main
  // menu re-reads wiki/weekly-reviews/<year>-W<week>.md without re-running.
  if (!weeklySummaryRanThisBrainSession) {
    runWeeklyGeneration();
    weeklySummaryRanThisBrainSession = true;
  }

  while (true) {
    // Exit alt screen so terminal scroll handles any overflow naturally
    process.stdout.write('\x1b[?1049l');
    process.stdout.write(`${BG}\x1b[2J\x1b[H`);

    const L = uiLeftPad();
    const border = '─'.repeat(W - 2);
    const right = `${BG}${' '.repeat(uiRightPad(L, W))}${BG}${c.white}\n`;
    const wl = `${BG}${c.white}${' '.repeat(L)}`;
    const weekTitle = `  Weekly Review  ·  Week ${weekNum}, ${year}`;
    process.stdout.write(`${wl}${c.border}┌${border}┐${right}`);
    process.stdout.write(`${wl}${c.border}│${c.bright}${c.white}${weekTitle}${' '.repeat(Math.max(0, W - 2 - vw(weekTitle)))}${c.border}│${right}`);
    process.stdout.write(`${wl}${c.border}└${border}┘${right}`);

    const body = readWeekDisplayBody();
    if (body) {
      body.split('\n').forEach(l => console.log(`  ${l}`));
      console.log('');
    } else {
      console.log(`  ${c.red}Failed to generate summary.`);
    }

    const action = await select('Actions', [
      { title: 'Add weekly note', value: 'note' },
      { title: 'Back to menu',   value: 'back' },
    ]);

    // Re-enter alt screen before any further rendering
    process.stdout.write('\x1b[?1049h');

    if (action === 'back' || action === null) return;
    if (action === 'note') {
      clearScreen();
      const note = await input('Weekly note');
      if (note) sendMessageToLog(`[WEEKLY] ${note}`);
      await new Promise(r => setTimeout(r, 700));
    }
  }
}

// ── Start: Run import + triage before showing dashboard ───────────────────────
async function startup() {
  clearScreen();
  const loadingLines = [
    `${c.bright}${c.white}1% Better Everyday`,
    '',
    `${c.dim}Loading your second brain…`,
    `${c.dim}Fetching messages & processing tasks`,
  ];

  const L = uiLeftPad();
  const binner = W - 2;
  const border = '─'.repeat(binner);
  const right = `${BG}${' '.repeat(uiRightPad(L, W))}${BG}${c.white}\n`;
  const left = `${BG}${c.white}${' '.repeat(L)}`;
  process.stdout.write(`${left}${c.border}┌${border}┐${right}`);
  loadingLines.forEach((line) => {
    const stripped = line.replace(/\x1b\[[0-9;]*m/g, '');
    const pad = Math.max(0, W - 4 - vw(stripped));
    process.stdout.write(`${left}${c.border}│ ${line}${' '.repeat(pad)} ${c.border}│${right}`);
  });
  process.stdout.write(`${left}${c.border}└${border}┘${right}`);

  // Fetch any new Telegram messages and process them
  const { execSync } = require('child_process');
  try {
    execSync(`node "${path.join(__dirname, 'daily-import.js')}"`, { stdio: 'ignore' });
  } catch (e) {
    // Ignore errors - import might fail if no new messages
  }

  mainMenu();
}

startup();
