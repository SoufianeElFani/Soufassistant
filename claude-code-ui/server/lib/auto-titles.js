/*
 * Short titles for conversations. The list used to show each conversation's
 * first message cut at 80 characters ("J'aimerais créer créer un module
 * convers…" three times over); after the first reply, a quick Haiku call now
 * names it in a few words ("Module de brainstorm vocal"). A title the user set
 * by hand always wins (session-tools.js decoratedSessions).
 *
 * The call is its own throwaway query (persistSession: false, no tools), on
 * the transcript's first prompt as stored — pseudonymised in a confidential
 * conversation, so nothing new leaves. Older conversations are named in the
 * background, newest first, a few at a time.
 */
import { query } from '@anthropic-ai/claude-agent-sdk';
import { WORK_DIR } from './config.js';
import { MCP_FREE_SETTINGS } from './mcp.js';
import { listSessions, firstPrompt } from './sessions.js';
import { autoTitle, setAutoTitle, folderOf, setFolder, decoratedSessions } from './session-tools.js';
import { list as listFiches } from './client-files.js';
import { runtime } from './state.js';
import { broadcast } from './broadcast.js';
import { log } from './log.js';

export const ENABLED = (process.env.AUTO_TITLES || (process.env.NODE_ENV === 'test' ? 'off' : 'on')) !== 'off';
const MODEL = process.env.AUTO_TITLE_MODEL || 'haiku';
const BACKFILL = 40;          // older conversations named at start-up, newest first
const TIMEOUT_MS = 30000;

const SYSTEM = 'Tu nommes et ranges des conversations. Réponds en JSON seul : {"title": "…", "dossier": "…"}. title : 2 à 6 mots, dans la langue du message, sans guillemets, sans point final, sans emoji ; garde les pseudonymes tels quels (Client-A, Personne-3…). dossier : le client ou le projet concerné si le message en nomme un (pseudonyme exact), sinon une de ces catégories : Maison, Soufassistant, Travail, Perso.';
export const FOLDERS = ['Maison', 'Soufassistant', 'Travail', 'Perso'];

/** The model's JSON (or bare title) → { title, folder }. Pure. */
export function parseNaming(raw, known = []) {
  const m = /\{[\s\S]*\}/.exec(String(raw || ''));
  let title = null, folder = null;
  if (m) { try { const j = JSON.parse(m[0]); title = cleanTitle(j.title); folder = String(j.dossier || '').trim().slice(0, 40) || null; } catch { /* below */ } }
  if (!title && !m) title = cleanTitle(raw);
  if (folder) {
    const k = [...known, ...FOLDERS].find((x) => x.toLowerCase() === folder.toLowerCase());
    folder = k || (/^(Client|Projet|Partenaire)-[A-Z0-9]{1,3}$/.test(folder) ? folder : 'Travail');
  }
  return { title, folder };
}

/** The model's answer → a clean title, or null. Pure. */
export function cleanTitle(raw) {
  const t = String(raw || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  const out = t.replace(/^(titre|title)\s*:\s*/i, '').replace(/^["'«“\s]+|["'»”.\s]+$/g, '').replace(/\*\*/g, '').trim();
  return out && out.length <= 70 ? out : null;
}

async function ask(prompt, known) {
  const abortController = new AbortController();
  const timer = setTimeout(() => abortController.abort(), TIMEOUT_MS);
  let text = '';
  try {
    const q = query({
      prompt: `Clients et projets connus : ${known.join(', ') || 'aucun'}.\nMessage :\n"""\n${prompt.slice(0, 1500)}\n"""`,
      options: { cwd: WORK_DIR, abortController, model: MODEL, persistSession: false, settings: MCP_FREE_SETTINGS,
        tools: [], settingSources: [], plugins: [], maxTurns: 1, systemPrompt: SYSTEM },
    });
    for await (const ev of q) {
      if (ev.type === 'assistant') for (const b of ev.message?.content || []) if (b.type === 'text') text += b.text;
    }
  } finally { clearTimeout(timer); }
  return parseNaming(text, known);
}

let busy = false;
const queue = [];

async function drain() {
  if (busy) return;
  busy = true;
  try {
    while (queue.length) {
      const id = queue.shift();
      if (autoTitle(id) && folderOf(id)) continue;
      const prompt = firstPrompt(id);
      if (!prompt) continue;
      try {
        const { title, folder } = await ask(prompt, listFiches().map((f) => f.name));
        if (folder) setFolder(id, folder);
        if (title && !autoTitle(id)) setAutoTitle(id, title);
        if (title || folder) {
          broadcast({ type: 'sessions', sessions: decoratedSessions(), activeId: runtime.activeSessionId });
        }
      } catch (e) { log('WARN', `auto title: ${e?.message || e}`); }
    }
  } finally { busy = false; }
}

/** A conversation got a reply: name it if it has no title yet. Never throws. */
export function afterReply(sessionId) {
  if (!ENABLED || !sessionId || (autoTitle(sessionId) && folderOf(sessionId)) || queue.includes(sessionId)) return;
  queue.unshift(sessionId);
  drain().catch(() => {});
}

/** At start-up: the recent conversations still named by their first message. */
export function backfill() {
  if (!ENABLED) return;
  for (const s of listSessions().slice(0, BACKFILL)) if (!(autoTitle(s.id) && folderOf(s.id)) && !queue.includes(s.id)) queue.push(s.id);
  drain().catch(() => {});
}
