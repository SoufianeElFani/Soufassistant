/*
 * Building the transcript: user bubbles, assistant text, tool calls and their
 * results, and rebuilding the whole thing from stored history on reconnect.
 */
import { icon as iconSvg, toolIcon, toolLabel } from './icons.js';
import { reveal, revealDom } from './confidential.js';
import { S } from './state.js';
import { clearScreen } from './commands.js';
import { messagesEl } from './dom.js';
import { addCopyButton, renderMarkdown } from './links.js';
import { scrollBottom } from './scroll.js';
import { renderUsage } from './usage-panel.js';
import { artifactCard } from './artifacts.js';
import { t, LOCALE } from './i18n.js';
import { setThinkingStep } from './thinking.js';
import { attachReplyActions, attachAllReplyActions } from './reply-actions.js';

// ── Message rendering ──────────────────────────────────────────────────────

// Compact HH:MM timestamp shown on each message. `ts` (epoch ms) comes from the
// stored transcript on reload; live messages pass nothing and get stamped now.
// Tool call elements by id, so a result can be attached to the call it came
// from — a tool_result event carries only the id.
export const toolCallEls = new Map();

export function fmtTime(ms) {
  const d = ms ? new Date(ms) : new Date();
  return d.toLocaleTimeString(LOCALE ? [LOCALE] : [], { hour: '2-digit', minute: '2-digit' });
}
export function addTime(bubble, ts) {
  const tm = document.createElement('span');
  tm.className = 'msg-time';
  tm.textContent = fmtTime(ts);
  tm.title = (ts ? new Date(ts) : new Date()).toLocaleString(LOCALE ? [LOCALE] : []);
  bubble.appendChild(tm);
}

export function appendUserBubble(text, ts, atts, { steer = false } = {}) {
  S.lastAssistantBubble = null;
  endToolGroup();
  const div = mkBubble('user');
  // Added while Claude was working: it took it in without stopping.
  if (steer) {
    div.classList.add('bubble-steer');
    const tag = document.createElement('div');
    tag.className = 'bubble-steer-tag';
    tag.textContent = t('Ajouté pendant que Claude travaillait', 'Added while Claude was working');
    div.querySelector('.bubble-content').before(tag);
  }
  const content = div.querySelector('.bubble-content');
  // Attachment thumbnails/chips (live send only) above the text.
  if (atts && atts.length) {
    const wrap = document.createElement('div');
    wrap.className = 'bubble-attachments';
    for (const a of atts) {
      if (a.isImage && a.dataUrl) {
        const img = document.createElement('img');
        img.className = 'bubble-attach-img'; img.src = a.dataUrl; img.alt = a.name;
        wrap.appendChild(img);
      } else {
        const chip = document.createElement('span');
        chip.className = 'bubble-attach-file'; chip.textContent = '📎 ' + a.name;
        wrap.appendChild(chip);
      }
    }
    content.appendChild(wrap);
  }
  if (text) {
    const tx = document.createElement('div');
    tx.textContent = text;
    revealDom(tx);   // a replayed (pseudonymised) message shows the real names
    content.appendChild(tx);
  }
  addTime(div, ts);
  messagesEl.appendChild(div);
  scrollBottom();
}

export function appendAssistantText(text, ts) {
  // The finished block replaces whatever was streamed of it.
  dropStream();
  if (!S.lastAssistantBubble) {
    endToolGroup();
    S.lastAssistantBubble = mkBubble('assistant');
    addTime(S.lastAssistantBubble, ts);
    messagesEl.appendChild(S.lastAssistantBubble);
  }
  const content = S.lastAssistantBubble.querySelector('.bubble-content');
  content._rawMd = (content._rawMd || '') + text;
  renderMarkdown(content, content._rawMd);
  scrollBottom();
}

// ── Streaming: the reply shown as it is written ──────────────────────────────
// The server sends the reply's text as `text_delta`s (batched, ~60 ms) ahead of
// the finished block, which arrives as the usual `text` and replaces it. Two
// things keep this from slowing a long reply down: the screen is redrawn at
// most once per frame — and less often still when a redraw turns out to be
// slow (a phone): the wait between redraws is a few times what the last one
// cost — and only the paragraph being written is re-rendered: everything up to
// the last blank line outside a code block is rendered once and then left alone.
let live = null;   // { content, el, tail, buf, frozen, pending, last, cost }

export function streamingEnabled() {
  return localStorage.getItem('streamReplies') !== 'off';
}

export function appendTextDelta(text) {
  if (!text || !streamingEnabled()) return;
  if (live && !live.el.isConnected) live = null;   // the screen was rebuilt under it
  if (!live) {
    if (!S.lastAssistantBubble) {
      endToolGroup();
      S.lastAssistantBubble = mkBubble('assistant');
      addTime(S.lastAssistantBubble);
      messagesEl.appendChild(S.lastAssistantBubble);
    }
    const content = S.lastAssistantBubble.querySelector('.bubble-content');
    const el = document.createElement('div');
    el.className = 'stream-live';
    const tail = document.createElement('div');
    tail.className = 'stream-tail';
    el.appendChild(tail);
    content.appendChild(el);
    S.lastAssistantBubble.classList.add('streaming');
    live = { content, el, tail, buf: '', frozen: 0, pending: false, last: 0, cost: 0 };
  }
  live.buf += text;
  scheduleStreamRender();
}

function scheduleStreamRender() {
  if (!live || live.pending) return;
  live.pending = true;
  const gap = Math.min(1000, Math.max(0, live.cost * 4));
  const wait = Math.max(0, live.last + gap - performance.now());
  const go = () => requestAnimationFrame(renderStream);
  if (wait > 0) setTimeout(go, wait); else go();
}

/** Where the settled part of a streamed text ends: just after the last blank
 *  line that is not inside a code block (fences tracked from `from`, which is
 *  itself always outside one). */
export function settledEnd(text, from = 0) {
  let inFence = false;
  let cut = from;
  let i = from;
  while (i < text.length) {
    const nl = text.indexOf('\n', i);
    const end = nl < 0 ? text.length : nl;
    const line = text.slice(i, end);
    if (/^\s{0,3}(```|~~~)/.test(line)) inFence = !inFence;
    else if (!inFence && nl >= 0 && line.trim() === '' && end > from) cut = end + 1;
    if (nl < 0) break;
    i = nl + 1;
  }
  return cut;
}

function renderStream() {
  if (!live) return;
  live.pending = false;
  if (!live.el.isConnected) { live = null; return; }
  const t0 = performance.now();
  const cut = settledEnd(live.buf, live.frozen);
  if (cut > live.frozen) {
    const seg = document.createElement('div');
    seg.className = 'stream-seg';
    renderMarkdown(seg, live.buf.slice(live.frozen, cut));
    live.el.insertBefore(seg, live.tail);
    live.frozen = cut;
  }
  renderMarkdown(live.tail, live.buf.slice(live.frozen));
  live.last = performance.now();
  live.cost = live.last - t0;
  scrollBottom();
}

/** Throw away what was streamed (its finished text is about to be rendered). */
function dropStream() {
  if (!live) return;
  live.el.remove();
  live.content.closest('.bubble')?.classList.remove('streaming');
  live = null;
}

/**
 * The turn moved on (a tool call, its end, a stop) without the finished block
 * arriving: keep what was streamed as the bubble's text.
 */
export function finishStream() {
  if (!live) return;
  const { content, buf, el } = live;
  dropStream();
  if (!el.isConnected || !buf) return;
  content._rawMd = (content._rawMd || '') + buf;
  renderMarkdown(content, content._rawMd);
}

export function appendToolUse(id, name, input) {
  const el = document.createElement('div');
  el.className = 'tool-call';

  const header = document.createElement('div');
  header.className = 'tool-call-header';

  const icon = document.createElement('span');
  icon.className = 'tool-icon';
  icon.innerHTML = iconSvg(toolIcon(name), 15);
  el.dataset.tool = name;

  const nameEl = document.createElement('span');
  nameEl.className = 'tool-call-name';
  nameEl.textContent = toolLabel(name);
  nameEl.title = name;

  // What the step does, in words (its description when it has one); the raw
  // command stays in the tooltip and in the opened row.
  const summaryEl = document.createElement('span');
  summaryEl.className = 'tool-call-summary';
  const desc = reveal(stepText(name, input));
  summaryEl.textContent = desc;
  const raw = reveal(getInputSummary(name, input));
  if (raw && raw !== desc) summaryEl.title = raw;
  el._desc = desc || toolLabel(name);

  const statusEl = document.createElement('span');
  statusEl.className = 'tool-call-status status-running';

  const chevron = document.createElement('span');
  chevron.className = 'tool-call-chevron';
  chevron.innerHTML = iconSvg('chevron', 14);

  header.append(icon, nameEl, summaryEl, statusEl, chevron);

  const body = document.createElement('div');
  body.className = 'tool-call-body';
  body.appendChild(renderToolInput(name, input));

  el.append(header, body);
  header.onclick = () => el.classList.toggle('expanded');

  const group = ensureToolGroup();
  const st = group._st;
  st.count++;
  st.running.add(el);
  const label = toolLabel(name);
  if (st.names[st.names.length - 1] !== label) st.names.push(label);
  st.descs.push(el._desc);
  group.querySelector('.tool-group-body').appendChild(el);
  refreshToolGroup(group);
  if (!S.suppressAutoScroll) setThinkingStep(el._desc);

  scrollBottom();

  toolCallEls.set(id, el);
}

// A tool call's input, rendered as something readable where the shape is known.
// A question is the case that matters most: {questions:[…]} as raw JSON is
// unreadable, and it's the one tool call whose input is addressed to a person.
export function renderToolInput(name, input) {
  if (name === 'AskUserQuestion' && Array.isArray(input && input.questions)) {
    const wrap = document.createElement('div');
    wrap.className = 'tool-call-questions';
    for (const q of input.questions) {
      const h = document.createElement('div');
      h.className = 'tool-call-q';
      h.textContent = q.question || q.header || '';
      wrap.appendChild(h);
      if (Array.isArray(q.options) && q.options.length) {
        const ul = document.createElement('ul');
        ul.className = 'tool-call-q-opts';
        for (const o of q.options) {
          const li = document.createElement('li');
          li.textContent = (o && o.label) || String(o);
          ul.appendChild(li);
        }
        wrap.appendChild(ul);
      }
    }
    return wrap;
  }
  const pre = document.createElement('pre');
  pre.className = 'tool-call-input';
  const raw = JSON.stringify(input || {}, null, 2);
  pre.textContent = reveal(raw.length > 600 ? raw.slice(0, 600) + '\n…' : raw);
  addCopyButton(pre);
  return pre;
}

// ── Runs of tool calls ───────────────────────────────────────────────────────
// A turn is often twenty Reads and Bashes in a row, which buries the prose on
// either side of it. Adjacent calls collapse into a single row — and they do it
// *as they arrive*, not once the turn ends: a run only folded away at the end
// meant watching the transcript unfurl into a wall of tool calls first, which is
// exactly the mess the folding exists to prevent.
//
// Nothing is hidden that you were actually watching: the folded header names the
// call that's running right now, and afterwards which tools ran and whether any
// failed. Clicking it opens the run — and once you've done that, later calls
// joining the run must not fold it back up under you (`_touched`).
export function ensureToolGroup() {
  if (S.currentToolGroup) return S.currentToolGroup;
  const group = document.createElement('div');
  group.className = 'tool-group';
  group._st = { count: 0, failed: 0, running: new Set(), names: [], descs: [], fails: [], touched: false };

  const gh = document.createElement('div');
  gh.className = 'tool-group-header hidden';
  gh.innerHTML =
    `<span class="tool-group-icon">${iconSvg('activity', 15)}</span>` +
    '<span class="tool-group-count"></span>' +
    '<span class="tool-group-summary"></span>' +
    `<span class="tool-group-chevron">${iconSvg('chevron', 14)}</span>`;
  gh.onclick = () => {
    group._st.touched = true;
    group.classList.toggle('collapsed');
  };

  const body = document.createElement('div');
  body.className = 'tool-group-body';

  group.append(gh, body);
  messagesEl.appendChild(group);
  S.currentToolGroup = group;
  return group;
}

// What a folded run says about itself: while something is running, the call
// still going; once it's done, which tools ran. Consecutive repeats collapse to
// one entry — six Reads in a row reads "Read", not "Read · Read · Read · …".
export function groupSummary(st) {
  const running = [...st.running].pop();
  if (running) return `${t('En cours : ', 'Running: ')}${running._desc || ''}`;
  const fail = st.fails[st.fails.length - 1];
  if (fail) return `${t('Échec : ', 'Failed: ')}${fail.desc}${fail.why ? ` — ${fail.why}` : ''}`;
  // Consecutive repeats collapse to one entry ("Lire a.yaml" ×3 reads once).
  const seen = st.descs.filter((d, i) => d && d !== st.descs[i - 1]);
  return seen.length > 3 ? `${seen.slice(0, 3).join(' · ')} +${seen.length - 3}` : seen.join(' · ');
}

export function refreshToolGroup(group) {
  const st = group && group._st;
  if (!st) return;
  const gh = group.querySelector('.tool-group-header');

  // One call speaks for itself; the group only takes over once there's a run.
  gh.classList.toggle('hidden', st.count < 2);
  if (st.count < 2) group.classList.remove('collapsed');
  else if (!st.touched) group.classList.add('collapsed');

  gh.querySelector('.tool-group-count').textContent = t(
    `${st.count} étape${st.count !== 1 ? 's' : ''}${st.failed ? ` · ${st.failed} échec${st.failed !== 1 ? 's' : ''}` : ''}`,
    `${st.count} step${st.count !== 1 ? 's' : ''}${st.failed ? ` · ${st.failed} failed` : ''}`);
  gh.querySelector('.tool-group-summary').textContent = groupSummary(st);
  gh.classList.toggle('has-error', st.failed > 0);
  group.classList.toggle('running', st.running.size > 0);
}

export function endToolGroup() {
  if (!S.currentToolGroup) return;
  refreshToolGroup(S.currentToolGroup);
  S.currentToolGroup = null;
}

// `answered` marks an AskUserQuestion result: it comes back as an error (the
// answer rides on a denial — see the server's formatQuestionDenial) but is a
// perfectly ordinary reply, so it must not be rendered in red.
export function appendToolResult(id, output, isError, answered) {
  const el = toolCallEls.get(id);
  toolCallEls.delete(id);

  const text = typeof output === 'string' ? output : JSON.stringify(output, null, 2);
  const truncated = text.length > 800 ? text.slice(0, 800) + '\n…' : text;

  if (el) {
    const statusEl = el.querySelector('.tool-call-status');
    statusEl.className = 'tool-call-status ' + (isError ? 'status-error' : 'status-done');
    // A failed step says why, right under its name, without opening it.
    let why = '';
    if (isError) {
      why = reveal(failureReason(text));
      if (why) {
        const w = document.createElement('div');
        w.className = 'tool-call-why';
        w.textContent = why;
        el.querySelector('.tool-call-header').after(w);
      }
      el.classList.add('failed');
    }

    const body = el.querySelector('.tool-call-body');
    if (answered) {
      const label = document.createElement('div');
      label.className = 'tool-call-answer-label';
      label.textContent = t('Réponse', 'Answer');
      body.appendChild(label);
    }
    const resultEl = document.createElement('pre');
    resultEl.className = 'tool-call-result' + (isError ? ' result-error' : '');
    resultEl.textContent = reveal(truncated);
    body.appendChild(resultEl);
    addCopyButton(resultEl);

    // The run's header reports what happened while it's folded away, so it has
    // to hear about the call finishing (and failing) too.
    const group = el.closest('.tool-group');
    const st = group && group._st;
    if (st) {
      st.running.delete(el);
      if (isError) { st.failed++; st.fails.push({ desc: el._desc, why }); }
      refreshToolGroup(group);
    }
    setThinkingStep(null);
  } else {
    const div = document.createElement('div');
    div.className = 'tool-result' + (isError ? ' tool-result-error' : '');
    const pre = document.createElement('pre');
    pre.textContent = reveal(truncated);
    div.appendChild(pre);
    addCopyButton(pre);
    messagesEl.appendChild(div);
    scrollBottom();
  }
}

const base = (p) => String(p || '').split('/').filter(Boolean).pop() || String(p || '');
const clipTo = (s, n = 70) => (s && s.length > n ? s.slice(0, n) + '…' : s || '');

/**
 * What a step does, in words: a Bash call's own `description`, a subagent's
 * task, else a short phrase built from the input ("Lire sessions.js"). Pure.
 */
export function stepText(name, input = {}) {
  if (!input || typeof input !== 'object') input = {};
  const n = String(name || '').replace(/^mcp__.+?__/, '');
  const q = (s) => `« ${clipTo(s, 50)} »`;
  switch (n) {
    case 'Bash': return clipTo(input.description) || clipTo(input.command);
    case 'BashOutput': return t('Lire la sortie d\'une commande en arrière-plan', 'Read a background command\'s output');
    case 'KillShell': return t('Arrêter une commande en arrière-plan', 'Stop a background command');
    case 'Read': return `${t('Lire', 'Read')} ${base(input.file_path || input.path)}`;
    case 'Write': return `${t('Écrire', 'Write')} ${base(input.file_path)}`;
    case 'Edit': case 'MultiEdit': case 'NotebookEdit': return `${t('Modifier', 'Edit')} ${base(input.file_path || input.notebook_path)}`;
    case 'Glob': return `${t('Chercher des fichiers', 'Find files')} ${q(input.pattern)}`;
    case 'Grep': return `${t('Chercher', 'Search for')} ${q(input.pattern)}${input.path ? ` ${t('dans', 'in')} ${base(input.path)}` : ''}`;
    case 'WebFetch': { let h = input.url || ''; try { h = new URL(h).hostname; } catch { /* keep it */ } return `${t('Lire la page', 'Read the page')} ${h}`; }
    case 'WebSearch': return `${t('Recherche web', 'Web search')} ${q(input.query)}`;
    case 'Task': case 'Agent': return clipTo(input.description) || t('Sous-agent', 'Subagent');
    case 'TodoWrite': return t(`Plan (${(input.todos || []).length} étapes)`, `Plan (${(input.todos || []).length} steps)`);
    case 'Skill': return `${t('Suivre le skill', 'Follow the skill')} ${input.skill || input.name || ''}`.trim();
    case 'AskUserQuestion': { const x = (input.questions || [])[0] || {}; return clipTo(x.question || x.header) || t('Question', 'Question'); }
    case 'followup_add': return `${t('Ajouter un suivi : ', 'Add a follow-up: ')}${clipTo(input.title, 60)}`;
    case 'followup_list': return t('Consulter les suivis', 'Check the follow-ups');
    case 'followup_update': return input.status === 'done' ? t('Clôturer un suivi', 'Close a follow-up') : t('Mettre à jour un suivi', 'Update a follow-up');
    case 'client_file_read': return input.name ? `${t('Lire la fiche', 'Read the file of')} ${input.name}` : t('Lister les fiches', 'List the client files');
    case 'client_file_note': return `${t('Noter dans la fiche', 'Note in the file of')} ${input.name || ''}`;
    case 'client_file_write': return `${t('Mettre à jour la fiche', 'Update the file of')} ${input.name || ''}`;
    case 'search_conversations': return `${t('Chercher dans les conversations', 'Search past conversations')} ${q(input.query)}`;
    case 'read_conversation': return t('Relire une conversation passée', 'Read a past conversation');
    case 'generate_image': return t('Générer une image', 'Generate an image');
    default: {
      const g = getInputSummary(name, input);
      return g ? `${toolLabel(name)} · ${g}` : toolLabel(name);
    }
  }
}

/**
 * Why a step failed, in one line, from its output: the first line that reads
 * like an error ("Cannot find package…", "Permission denied"), else the first
 * meaningful line. Exit codes and tool wrappers are skipped. Pure.
 */
export function failureReason(output) {
  const lines = String(output || '').replace(/<\/?tool_use_error>/g, '').split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^Exit code \d+$/i.test(l) && !/^at\s/.test(l) && !/^[\^~\s]+$/.test(l) && !/^node:internal/.test(l)
      && !/^Node\.js v[\d.]+$/.test(l) && !/[;{}]\s*$/.test(l));   // stack frames, carets, code lines
  if (!lines.length) return '';
  if (/doesn't want to proceed|user denied|rejected/i.test(lines[0])) return t('refusé par toi', 'you declined it');
  // An error's own message first ("Error [X]: Cannot find…", "fatal: …"), then any line that reads like one.
  const strong = lines.find((l) => /^(\w*(Error|Exception)\b[^:]{0,60}:|error\b|erreur\b|fatal\b|E:\s)/i.test(l));
  const weak = lines.find((l) => /not found|introuvable|no such|cannot|can't|unable|invalid|denied|refus|timed? ?out|permission|forbidden|unauthori[sz]ed|failed|échec/i.test(l));
  return clipTo((strong || weak || lines[0]).replace(/^\w*(Error|Exception)(\s*\[[^\]]+\])?:\s*/, ''), 140);
}

// The one-line gist of a call, shown beside the tool name on the collapsed row.
// Named tools get the argument that actually identifies the call; anything else
// falls back to the first string in the input.
export function getInputSummary(name, input) {
  if (!input || typeof input !== 'object') return '';
  const clip = (s) => (s && s.length > 52 ? s.slice(0, 52) + '…' : s || '');
  switch (name) {
    case 'Bash': return clip(input.command);
    case 'Read': case 'Write': case 'Edit': case 'MultiEdit': case 'NotebookEdit':
      return clip(input.file_path || input.path);
    case 'Glob': return clip(input.pattern);
    case 'Grep': return clip(`${input.pattern || ''}${input.path ? ` in ${input.path}` : ''}`);
    case 'WebFetch': return clip(input.url);
    case 'WebSearch': return clip(input.query);
    case 'Task': case 'Agent': return clip(input.description || (input.prompt || '').slice(0, 80));
    case 'TodoWrite': return `${(input.todos || []).length} items`;
    // {questions:[…]} has no top-level string, so the fallback would find
    // nothing and the row would read as a bare "AskUserQuestion".
    case 'AskUserQuestion': {
      const q = (input.questions || [])[0] || {};
      return clip(q.question || q.header);
    }
    default: {
      const entries = Object.entries(input);
      if (!entries.length) return '';
      const [, val] = entries[0];
      const head = clip(typeof val === 'string' ? val : JSON.stringify(val));
      return entries.length > 1 ? `${head}  +${entries.length - 1}` : head;
    }
  }
}

export function appendResultLine({ success, turns }) {
  endToolGroup();
  attachReplyActions();
  const div = document.createElement('div');
  div.className = 'result-line';
  const parts = [success ? t('Terminé', 'Done') : t('Terminé avec des erreurs', 'Finished with errors')];
  if (turns != null) parts.push(t(`${turns} tour${turns !== 1 ? 's' : ''}`, `${turns} turn${turns !== 1 ? 's' : ''}`));
  div.textContent = parts.join(' · ');
  messagesEl.appendChild(div);
  scrollBottom();
}

export function appendCompactedDivider({ trigger, preTokens, postTokens }) {
  endToolGroup();
  S.lastAssistantBubble = null;
  const div = document.createElement('div');
  div.className = 'compacted-divider';
  let label = trigger === 'auto' ? t('Contexte résumé automatiquement', 'Context auto-compacted') : t('Contexte résumé', 'Context compacted');
  if (preTokens && postTokens) label += ` — ${fmtTokens(preTokens)} → ${fmtTokens(postTokens)} tokens`;
  div.textContent = '⟳ ' + label;
  messagesEl.appendChild(div);
  scrollBottom();
}

export function appendErrorBubble(message) {
  endToolGroup();
  const div = document.createElement('div');
  div.className = 'error-bubble';
  div.textContent = message;
  messagesEl.appendChild(div);
  scrollBottom();
}

// A neutral, centered status line in the transcript (e.g. an auto-continue note).
export function appendInfoLine(text) {
  endToolGroup();
  S.lastAssistantBubble = null;
  const div = document.createElement('div');
  div.className = 'result-line';
  div.textContent = text;
  messagesEl.appendChild(div);
  scrollBottom();
}

export function appendInfoBubble(text) {
  S.lastAssistantBubble = null;
  endToolGroup();
  const div = mkBubble('assistant');
  const content = div.querySelector('.bubble-content');
  content._rawMd = text;
  renderMarkdown(content, text);
  messagesEl.appendChild(div);
  scrollBottom();
}

// A background task (a subagent, a backgrounded shell command) finishing up
// after the model's own reply already ended. The server has already stripped
// this down to {status, summary} — see sessions.js's parseTaskNotification —
// so what lands here is never the harness's raw <task-notification> XML.
export function appendTaskNotice({ status, summary }) {
  endToolGroup();
  S.lastAssistantBubble = null;
  const div = document.createElement('div');
  // Matches the other metadata pills (appendResultLine, appendInfoLine): no
  // per-message timestamp — the pill itself is the "when", right where it
  // happened in the transcript.
  div.className = 'result-line task-notice';
  const verb = status === 'failed' ? t('a échoué', 'failed') : status === 'stopped' ? t('arrêté', 'stopped') : t('terminé', 'finished');
  div.textContent = t(`Agent en arrière-plan ${verb} : ${summary}`, `Background agent ${verb}: ${summary}`);
  messagesEl.appendChild(div);
  scrollBottom();
}

// A report a background subagent delivered through SubagentHandback — model
// output, not the user's own words (see sessions.js: origin.kind === 'peer').
// Collapsible, like a folded tool-call group, so a long report doesn't push
// the reply that actually matters off screen.
export function appendAgentReport({ from, text, ts }) {
  endToolGroup();
  S.lastAssistantBubble = null;
  const details = document.createElement('details');
  details.className = 'agent-report';
  const summary = document.createElement('summary');
  summary.textContent = t(`Rapport de ${from || 'l\'agent en arrière-plan'}`, `Report from ${from || 'background agent'}`);
  addTime(summary, ts);
  // mkBubble('assistant'), not a bare div — the markdown typography (headings,
  // lists, code blocks) is scoped to .bubble-assistant .bubble-content in CSS.
  const bubble = mkBubble('assistant');
  const content = bubble.querySelector('.bubble-content');
  content._rawMd = text;
  renderMarkdown(content, text);
  details.append(summary, bubble);
  messagesEl.appendChild(details);
  scrollBottom();
}

// Rebuild the chat from a persisted transcript (on connect / reconnect).
// A reconnect replays the *whole* transcript, and clearScreen() empties the
// list — which resets scrollTop to 0 and re-pins S.stickToBottom. Left alone,
// every re-appended bubble then calls scrollBottom() and the view jumps back
// to the bottom while the user is reading. So: suppress the per-item
// auto-scroll, rebuild, then restore where they were in one silent move.
/** Group a conversation's artifacts by the reply that wrote them (same `ts`), oldest first. */
export function artifactGroups(artifacts) {
  const byTs = new Map();
  for (const f of artifacts || []) {
    const k = f.ts || 0;
    if (!byTs.has(k)) byTs.set(k, []);
    byTs.get(k).push(f);
  }
  return [...byTs.entries()].sort((x, y) => x[0] - y[0]).map(([ts, files]) => ({ ts, files }));
}

export function renderHistory(items, artifacts = []) {
  const wasPinned = S.stickToBottom;
  const prevTop   = messagesEl.scrollTop;
  S.suppressAutoScroll = true;
  clearScreen();
  // Each reply's artifact card goes back where it was: after that reply,
  // before the next prompt typed after it was written.
  const groups = artifactGroups(artifacts);
  const flushCards = (beforeTs) => {
    while (groups.length && (beforeTs == null || groups[0].ts < beforeTs)) {
      S.lastAssistantBubble = null;
      endToolGroup();
      messagesEl.appendChild(artifactCard(groups.shift().files));
    }
  };
  try {
    for (const it of items) {
      if (it.kind === 'user' && it.ts && groups.length) flushCards(it.ts);
      switch (it.kind) {
        case 'user':        S.usage.messages++; appendUserBubble(it.text, it.ts); break;
        case 'text':        appendAssistantText(it.text, it.ts); break;
        case 'tool_use':    S.lastAssistantBubble = null; appendToolUse(it.id, it.name, it.input); break;
        case 'tool_result': appendToolResult(it.id, it.output, it.isError, it.answered); break;
        case 'result':      S.lastAssistantBubble = null; appendResultLine(it);
                            S.usage.turns        += it.turns       || 0;
                            S.usage.cost         += it.cost        || 0;
                            S.usage.inputTokens  += it.inputTokens  || 0;
                            S.usage.outputTokens += it.outputTokens || 0;
                            S.usage.cacheReadTokens  += it.cacheReadTokens  || 0;
                            S.usage.cacheWriteTokens += it.cacheWriteTokens || 0;
                            break;
        case 'error':       S.lastAssistantBubble = null; appendErrorBubble(it.message); break;
        case 'task_notice': appendTaskNotice(it); break;
        case 'agent_report': appendAgentReport(it); break;
      }
    }
    S.lastAssistantBubble = null;
    endToolGroup();   // finalise (and collapse) any trailing tool-call group
    flushCards(null);
    attachAllReplyActions();
    renderUsage();    // keep the Usage panel in sync with the just-rebuilt totals
  } finally {
    S.suppressAutoScroll = false;
  }
  // Content above the reader is identical after a replay, so their old
  // scrollTop still points at the same place.
  S.stickToBottom = wasPinned;
  messagesEl.scrollTop = wasPinned ? messagesEl.scrollHeight : prevTop;
}

export function mkBubble(role) {
  const div = document.createElement('div');
  div.className = `bubble bubble-${role}`;
  const content = document.createElement('div');
  content.className = 'bubble-content';
  div.appendChild(content);
  return div;
}
