/*
 * Sessions, read from Claude Code's own on-disk store.
 *
 * Multi-session browsing is built on the canonical JSONL transcripts at
 * ~/.claude/projects/<encoded-cwd>/<session-id>.jsonl — the same files the CLI
 * writes, so a session started here can be picked up there and vice versa. The
 * only thing this app keeps of its own is a pointer to the active session.
 */
import { existsSync, readFileSync, writeFileSync, readdirSync, statSync, unlinkSync, openSync, readSync, closeSync } from 'fs';
import { writeFileAtomic } from './atomic.js';
import path from 'path';
import { STORE_DIR, ACTIVE_FILE } from './config.js';
import { runtime } from './state.js';

export function sessionFile(id) {
  return path.join(STORE_DIR, `${id}.jsonl`);
}

export function loadActive() {
  try {
    if (existsSync(ACTIVE_FILE)) {
      runtime.activeSessionId = JSON.parse(readFileSync(ACTIVE_FILE, 'utf8')).sessionId || null;
    }
  } catch (e) { console.warn('Could not load active session:', e.message); }
  // A pointer to a session that no longer exists would replay an empty chat for
  // ever, so drop it.
  if (runtime.activeSessionId && !existsSync(sessionFile(runtime.activeSessionId))) {
    runtime.activeSessionId = null;
  }
}

export function saveActive() {
  try { writeFileAtomic(ACTIVE_FILE, JSON.stringify({ sessionId: runtime.activeSessionId })); }
  catch (e) { console.warn('Could not save active session:', e.message); }
}

export function blockText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((b) => (typeof b === 'string' ? b : b.text || '')).join('');
  return JSON.stringify(content);
}

/**
 * Slash commands (e.g. /compact) are recorded in the transcript as user messages
 * wrapped in <command-name>…/<local-command-stdout>… tags. They are plumbing,
 * not conversation, so they are dropped from the rendered history.
 */
export function isCommandEcho(text) {
  return typeof text === 'string' &&
    (text.includes('<command-name>') || text.includes('<local-command-stdout>'));
}

/**
 * Any harness-authored envelope that can land as a `user`-role transcript line
 * without being a thing the human actually typed: a slash-command echo, a
 * stray task-notification (see below), or a system reminder. Generic beyond
 * isCommandEcho() because origin alone does not always distinguish these —
 * some CLI builds write a task-notification's body without stamping origin.
 */
export function isHarnessEcho(text) {
  return typeof text === 'string' &&
    (isCommandEcho(text) || text.includes('<task-notification>') || text.includes('<system-reminder>'));
}

/**
 * `origin.kind` values the SDK stamps on a `user`-role message that was never
 * typed by the human at the keyboard: a background task finishing
 * ('task-notification'), another of the user's own sessions sending a message
 * ('peer'), or anything else machine-originated. 'human' and an absent origin
 * (older transcripts, or this app's own synthesized turns) are the only kinds
 * rendered as an ordinary user bubble.
 */
export const NON_HUMAN_ORIGIN_KINDS = new Set([
  'task-notification', 'peer', 'channel', 'coordinator', 'observer', 'auto-continuation', 'observer-activity',
]);

/**
 * Pull the handful of fields a task-notification's injected text carries, for
 * the cases (older CLI builds) where it arrives as plain content rather than a
 * stamped origin. Tolerant of tag order and missing fields — this is read-only
 * display, never something to act on.
 */
export function parseTaskNotification(text) {
  if (typeof text !== 'string' || !text.includes('<task-notification>')) return null;
  const field = (tag) => text.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1];
  return {
    taskId: field('task-id') || null,
    status: field('status') || 'completed',
    summary: field('summary') || 'Background task finished',
  };
}

// The two messages formatQuestionDenial() can produce. Fixed strings, so
// matching them is safe — and only ever consulted for a tool_result whose
// tool_use isn't in `toolNames` (a transcript truncated above the call).
const QUESTION_ANSWER_RE = /^The user (answered your question\(s\):|closed the question dialog without answering\.)/;

/**
 * An AskUserQuestion is answered by *denying* the tool call with the answer as
 * the message, so it lands in the transcript as is_error:true on a perfectly
 * ordinary reply. That is a deliberate choice made for the model's benefit, not
 * a failure the reader should see in red.
 */
export function isQuestionAnswer(toolName, isError, text) {
  if (!isError) return false;
  if (toolName === 'AskUserQuestion') return true;
  return toolName === undefined && QUESTION_ANSWER_RE.test(text);
}

/** Cap a tool result so one chatty command cannot flood the transcript. */
export function truncateOutput(raw) {
  return raw.length > 4000 ? raw.slice(0, 4000) + '\n…[truncated]' : raw;
}

/**
 * Turn one stored JSONL line into render item(s), matching the live event
 * shapes. Each item carries `ts` (epoch ms) so the UI can show when a message
 * happened after a reload.
 *
 * `toolNames` is tool_use id → tool name, carried across the whole transcript by
 * parseSession: a tool_result line only ever carries the id.
 */
export function lineToItems(line, toolNames = new Map()) {
  const items = [];
  const msg = line.message;
  if (line.isMeta || line.isSidechain || line.isCompactSummary || !msg) return items;
  const ts = line.timestamp ? Date.parse(line.timestamp) || undefined : undefined;
  const push = (o) => items.push(ts ? { ...o, ts } : o);

  if (line.type === 'user') {
    const content = msg.content;
    const originKind = line.origin?.kind;

    // A task-notification is the harness telling the host a background task
    // finished — never something the human typed. It must never render as a
    // user bubble, live or after reloading history (see lineToItems tests).
    if (originKind === 'task-notification') {
      const text = typeof content === 'string' ? content : blockText(content);
      const n = parseTaskNotification(text) || {};
      push({ kind: 'task_notice', taskId: n.taskId || null, status: n.status || 'completed',
        summary: n.summary || 'Background task finished' });
      return items;
    }
    // A delivered SubagentHandback report: a peer session (here, a background
    // subagent) sending a message, with the harness envelope already stripped
    // into `body`. Shown as a labelled report, not as if the user said it.
    if (originKind === 'peer' && typeof line.origin.body === 'string') {
      push({ kind: 'agent_report', from: line.origin.name || line.origin.from || 'background agent',
        text: line.origin.body });
      return items;
    }
    // Any other non-human origin (channel, coordinator, observer, …): never a
    // user bubble, but not worth a dedicated rendering either.
    if (NON_HUMAN_ORIGIN_KINDS.has(originKind)) return items;

    if (typeof content === 'string') {
      if (content.trim() && !isHarnessEcho(content)) push({ kind: 'user', text: content });
    } else if (Array.isArray(content)) {
      for (const b of content) {
        if (b.type === 'text' && b.text) {
          if (!isHarnessEcho(b.text)) push({ kind: 'user', text: b.text });
        } else if (b.type === 'tool_result') {
          const raw = blockText(b.content);
          const answered = isQuestionAnswer(toolNames.get(b.tool_use_id), !!b.is_error, raw);
          push({ kind: 'tool_result', id: b.tool_use_id, output: truncateOutput(raw),
            isError: !!b.is_error && !answered, answered });
        }
      }
    }
  } else if (line.type === 'assistant') {
    for (const b of (msg.content || [])) {
      if (b.type === 'text' && b.text) push({ kind: 'text', text: b.text });
      else if (b.type === 'tool_use') {
        toolNames.set(b.id, b.name);
        push({ kind: 'tool_use', id: b.id, name: b.name, input: b.input });
      }
    }
  }
  return items;
}

// ── Reading transcripts without reading them whole ──────────────────────────
// A transcript only grows (the CLI appends), and it can reach tens of MB once
// screenshots and long tool outputs pile up. Reading every one in full on each
// connect is what made opening the app slow (5 s for ~300 MB here), so:
// titles read just the head of a file and are remembered, and parsed
// transcripts are cached and topped up with only the bytes appended since.

const CHUNK = 256 * 1024;

/**
 * Call `onLine(obj)` for each complete JSONL line from byte `start`, stopping
 * early when it returns true. Returns the byte offset just past the last
 * complete line read (a half-written last line is left for next time).
 */
function scanLines(file, start, onLine) {
  let fd;
  try { fd = openSync(file, 'r'); } catch { return start; }
  let pos = start;          // file position of the next read
  let done = start;         // end of the last complete line consumed
  let carry = null;         // bytes of a line split across reads
  const buf = Buffer.allocUnsafe(CHUNK);
  try {
    for (;;) {
      const n = readSync(fd, buf, 0, CHUNK, pos);
      if (n <= 0) break;
      pos += n;
      let chunk = buf.subarray(0, n);
      if (carry) { chunk = Buffer.concat([carry, chunk]); carry = null; }
      let from = 0;
      for (let nl = chunk.indexOf(10, from); nl !== -1; nl = chunk.indexOf(10, from)) {
        const line = chunk.toString('utf8', from, nl);
        done += nl - from + 1;
        from = nl + 1;
        if (!line.trim()) continue;
        let obj; try { obj = JSON.parse(line); } catch { continue; }
        if (onLine(obj)) return done;
      }
      if (from < chunk.length) carry = Buffer.from(chunk.subarray(from));
    }
  } finally { closeSync(fd); }
  return done;
}

/** First bytes of a file: tells a rewritten transcript from a grown one. */
function head(file) {
  let fd;
  try {
    fd = openSync(file, 'r');
    const b = Buffer.alloc(128);
    return b.subarray(0, readSync(fd, b, 0, 128, 0)).toString('latin1');
  } catch { return ''; }
  finally { if (fd !== undefined) closeSync(fd); }
}

const parsed = new Map();   // id → { ino, head, offset, items, toolNames }
const PARSED_MAX = 4;

export function parseSession(id) {
  const file = sessionFile(id);
  if (!id || !existsSync(file)) return [];
  let st; try { st = statSync(file); } catch { return []; }
  let c = parsed.get(id);
  if (c && (c.ino !== st.ino || st.size < c.offset || c.head !== head(file))) c = null;
  if (!c) c = { ino: st.ino, head: head(file), offset: 0, items: [], toolNames: new Map() };
  if (st.size > c.offset) {
    c.offset = scanLines(file, c.offset, (obj) => { c.items.push(...lineToItems(obj, c.toolNames)); });
  }
  parsed.delete(id);                     // most recently used goes last
  parsed.set(id, c);
  while (parsed.size > PARSED_MAX) parsed.delete(parsed.keys().next().value);
  return c.items.slice();
}

function promptOf(obj) {
  if (obj.type !== 'user' || obj.isMeta || obj.isSidechain || obj.isCompactSummary) return null;
  // A task-notification, a delivered subagent report, or any other
  // non-human origin was never typed by the user and must not become the
  // title — same rule as lineToItems().
  if (NON_HUMAN_ORIGIN_KINDS.has(obj.origin?.kind)) return null;
  const c = obj.message?.content;
  const text = typeof c === 'string' ? c : Array.isArray(c) ? (c.find((b) => b.type === 'text')?.text || '') : '';
  if (isHarnessEcho(text) || parseTaskNotification(text)) return null;
  return (text || '').trim() || null;
}

function titleOf(obj) {
  const t = (promptOf(obj) || '').replace(/\s+/g, ' ').trim();
  return t ? (t.length > 80 ? t.slice(0, 80) + '…' : t) : null;
}

/** The first prompt the user typed in a conversation, whole (read from the head of the file). */
export function firstPrompt(id) {
  let text = null;
  scanLines(sessionFile(id), 0, (obj) => !!(text = promptOf(obj)));
  return text;
}

// id → { ino, title } once found (the first prompt never changes), or
// { ino, title: null, offset } for a file with no prompt yet, so the next look
// starts where this one stopped.
const titles = new Map();

export function sessionTitle(id) {
  const file = sessionFile(id);
  let st; try { st = statSync(file); } catch { titles.delete(id); return null; }
  let c = titles.get(id);
  if (c && (c.ino !== st.ino || (c.title === null && st.size < c.offset))) c = null;
  if (c?.title) return c.title;
  let title = null;
  const offset = scanLines(file, c?.offset || 0, (obj) => !!(title = titleOf(obj)));
  titles.set(id, { ino: st.ino, title, offset });
  return title;
}

export function listSessions() {
  if (!existsSync(STORE_DIR)) return [];
  const out = [];
  for (const f of readdirSync(STORE_DIR)) {
    if (!f.endsWith('.jsonl')) continue;
    const id = f.slice(0, -6);
    let mtime = 0; try { mtime = statSync(path.join(STORE_DIR, f)).mtimeMs; } catch {}
    const title = sessionTitle(id);
    if (!title) continue;   // an empty shell the CLI left behind, not a conversation
    out.push({ id, title, updatedAt: mtime });
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function deleteSession(id) {
  parsed.delete(id);
  titles.delete(id);
  try { unlinkSync(sessionFile(id)); return true; }
  catch (e) { console.warn('Could not delete session:', e.message); return false; }
}
