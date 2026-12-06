/*
 * Délégation (1.10) — "prépare l'offre KUL pour jeudi" and walk away.
 *
 * A delegated task runs as its own unattended SDK query (like a scheduled
 * task: its own resumable session, never the conversation on screen), works to
 * the end without asking, and lands in "À valider" with the deliverables, the
 * assumptions it made and the points the user must decide. From there:
 * Valider (done), Corriger (the comment resumes the same session), or open the
 * conversation to look at everything it did.
 *
 *   permissions  trust rules (trust.js): reads and workspace writes go ahead;
 *                an action (send, delete, ha-tools call…) is refused with a
 *                note to list it under "Points à trancher" — nobody is there
 *                to say yes, and a delegated task must not act on its own
 *   questions    refused the same way: decide, note the assumption
 *   progress     the plan it keeps with TodoWrite, its step count and the
 *                step running now, broadcast as they change (the panel's
 *                progress bar)
 *   confidential the strict guard and the confidential prompt, as in a chat
 *
 * At most MAX_PARALLEL run at once; the others wait their turn ("queued").
 */
import path from 'path';
import { randomUUID } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { writeFileAtomic } from './atomic.js';
import { DATA_DIR, WORK_DIR, PLUGINS } from './config.js';
import { MCP_FREE_SETTINGS } from './mcp.js';
import { broadcast } from './broadcast.js';
import { log } from './log.js';
import { notify } from './notify.js';
import { classify } from './trust.js';
import { workspaceRoot } from './workspace.js';
import { internalTools } from './internal-tools.js';
import { ADDON_CONFIGS_HOOKS } from './permissions.js';
import { managerPrompt } from './manager.js';
import { profilePrompt } from './assistant.js';
import * as vault from './vault.js';

const FILE = () => path.join(DATA_DIR, 'delegations.json');
export const MAX_PARALLEL = 2;
const TIMEOUT_MS = 45 * 60 * 1000;

export const DELEGATE_PROMPT = `## Tâche déléguée
L'utilisateur t'a délégué cette tâche et n'est pas là : travaille seul jusqu'au bout.
- Commence par un plan court avec TodoWrite, et tiens-le à jour (l'utilisateur suit l'avancement).
- Ne pose aucune question : choisis l'hypothèse la plus raisonnable et note-la.
- N'envoie, ne publie, ne supprime rien et n'agis pas sur la maison : si c'est nécessaire, mets-le dans « Points à trancher ».
- Écris les livrables dans l'espace de travail, au bon endroit, nommés AAAA-MM-JJ_Sujet_detail.ext.
- Termine OBLIGATOIREMENT ta réponse finale par ce bloc, rempli :
## À valider
**Résumé** — deux ou trois lignes : ce que tu as fait.
**Livrables**
- chemin/relatif/dans/l'espace/de/travail.ext
**Hypothèses prises**
- …
**Points à trancher**
- …`;

let state = null;
const live = new Map();   // id → AbortController

function load() {
  if (state) return state;
  try { state = existsSync(FILE()) ? JSON.parse(readFileSync(FILE(), 'utf8')) : { items: [] }; } catch { state = { items: [] }; }
  state.items ||= [];
  // A task that was running when the app stopped did not finish: say so.
  for (const d of state.items) if (d.status === 'running' || d.status === 'queued') { d.status = 'failed'; d.error = 'Interrompue par un redémarrage de l\'app : relance-la.'; }
  return state;
}
function save() { writeFileAtomic(FILE(), JSON.stringify(state, null, 1)); }
export function reset() { state = null; live.clear(); }
export function list() { return load().items; }
export function message() { return { type: 'delegations', items: list() }; }
function changed() { save(); broadcast(message()); }

/** The "## À valider" block of a final reply → its parts. Pure. */
export function parseReview(text) {
  const s = String(text || '');
  const i = s.search(/^##\s*À valider\s*$/mi);
  const block = i >= 0 ? s.slice(i) : '';
  const part = (name) => {
    const m = new RegExp(`\\*\\*${name}\\*\\*\\s*(?:—|-|:)?\\s*([\\s\\S]*?)(?=\\n\\*\\*[A-ZÀ-Ý][^*]+\\*\\*|$)`, 'i').exec(block);
    return m ? m[1].trim() : '';
  };
  const items = (t) => t.split('\n').map((l) => l.replace(/^\s*[-*•]\s*/, '').trim()).filter((l) => l && l !== '…');
  return {
    found: i >= 0,
    summary: part('Résumé').replace(/\n+/g, ' ').trim() || (i >= 0 ? '' : s.trim().split('\n').filter(Boolean).slice(-3).join(' ').slice(0, 400)),
    deliverables: items(part('Livrables')).map((l) => l.replace(/^`|`$/g, '')),
    assumptions: items(part('Hypothèses prises')),
    decisions: items(part('Points à trancher')),
  };
}

export function start({ text, title, deadline = null, confidential = false }) {
  const s = load();
  const brief = String(text || '').trim();
  if (!brief) throw new Error('Décris la tâche à déléguer.');
  const d = {
    id: randomUUID().slice(0, 8), title: String(title || brief.split('\n')[0]).slice(0, 90), brief, deadline: deadline || null,
    confidential: !!confidential, status: 'queued', sessionId: null, createdAt: Date.now(), startedAt: null, finishedAt: null,
    plan: [], steps: 0, lastStep: '', review: null, error: null, rounds: 0,
  };
  s.items.unshift(d);
  s.items = s.items.slice(0, 100);
  changed();
  pump();
  return d;
}

export function approve(id) {
  const d = load().items.find((x) => x.id === id);
  if (!d) throw new Error('Tâche introuvable.');
  d.status = 'approved';
  d.approvedAt = Date.now();
  changed();
}

export function rework(id, comment) {
  const d = load().items.find((x) => x.id === id);
  if (!d) throw new Error('Tâche introuvable.');
  const c = String(comment || '').trim();
  if (!c) throw new Error('Dis ce qu\'il faut corriger.');
  d.pending = d.confidential ? safeMask(c) : c;
  d.status = 'queued';
  d.review = null;
  changed();
  pump();
}

export function cancel(id) {
  const d = load().items.find((x) => x.id === id);
  if (!d) return;
  live.get(id)?.abort();
  if (['queued', 'running'].includes(d.status)) { d.status = 'failed'; d.error = 'Arrêtée.'; }
  changed();
}

export function remove(id) {
  cancel(id);
  const s = load();
  s.items = s.items.filter((x) => x.id !== id);
  changed();
}

function safeMask(t) { try { return vault.mask(t, { learn: true }); } catch { return t; } }

function pump() {
  for (const d of load().items.slice().reverse()) {
    if (live.size >= MAX_PARALLEL) break;
    if (d.status === 'queued' && !live.has(d.id)) run(d).catch((e) => log('WARN', `delegation ${d.id}: ${e.message}`));
  }
}

/** The tool decision for a delegated run: trust rules, and no one to ask. Exported for tests. */
export function delegatedCanUseTool(workspace) {
  return async (toolName, input) => {
    if (toolName === 'AskUserQuestion') {
      return { behavior: 'deny', message: 'Tâche déléguée : personne ne peut répondre maintenant. Choisis l\'hypothèse la plus raisonnable, note-la dans « Hypothèses prises », et continue.' };
    }
    if (classify(toolName, input, { workspace }) === 'allow') return { behavior: 'allow', updatedInput: input };
    return { behavior: 'deny', message: 'Tâche déléguée : cette action (envoyer, publier, supprimer, agir sur la maison…) demande l\'accord de l\'utilisateur. Ne la fais pas : ajoute-la dans « Points à trancher » et continue.' };
  };
}

async function run(d) {
  const abortController = new AbortController();
  live.set(d.id, abortController);
  const timer = setTimeout(() => abortController.abort(), TIMEOUT_MS);
  d.status = 'running';
  d.startedAt ||= Date.now();
  d.error = null;
  d.rounds++;
  changed();
  const prompt = d.pending || d.brief;
  const isRework = !!d.pending;
  delete d.pending;
  let text = '';
  let lastBroadcast = 0;
  const tick = (force = false) => { if (force || Date.now() - lastBroadcast > 1500) { lastBroadcast = Date.now(); changed(); } };

  const system = [DELEGATE_PROMPT, managerPrompt({ confidential: d.confidential }), profilePrompt({ confidential: d.confidential }),
    d.confidential ? vault.CONFIDENTIAL_PROMPT : '', d.deadline ? `Échéance donnée par l'utilisateur : ${d.deadline}.` : ''].filter(Boolean).join('\n\n');
  const hooks = { ...(ADDON_CONFIGS_HOOKS || {}) };
  if (d.confidential) hooks.PreToolUse = [...(hooks.PreToolUse || []), { hooks: [vault.strictGuard(() => vault.protectedRoots(workspaceRoot()), WORK_DIR)] }];
  const opts = {
    cwd: WORK_DIR, abortController, plugins: PLUGINS, settings: MCP_FREE_SETTINGS,
    systemPrompt: { type: 'preset', preset: 'claude_code', append: system },
    canUseTool: delegatedCanUseTool(workspaceRoot()), enableFileCheckpointing: true,
  };
  if (hooks.PreToolUse) opts.hooks = hooks;
  if (d.sessionId) opts.resume = d.sessionId;
  try {
    opts.mcpServers = { soufassistant: internalTools({
      targetDir: () => path.join(workspaceRoot(), 'Images'), workspaceRoot, key: () => d.sessionId || `delegation:${d.id}`,
      chat: false, manager: true, confidential: d.confidential, reveal: false, noWhatsapp: true,
    }).server };
  } catch (e) { log('WARN', `delegation tools unavailable: ${e.message}`); }

  try {
    const q = query({ prompt: isRework ? `Correction demandée par l'utilisateur : ${prompt}\n\nReprends le travail en conséquence et termine à nouveau par le bloc « ## À valider ».` : prompt, options: opts });
    for await (const ev of q) {
      if (ev.type === 'system' && ev.subtype === 'init' && ev.session_id) { d.sessionId = ev.session_id; tick(true); }
      else if (ev.type === 'assistant') {
        for (const b of ev.message?.content || []) {
          if (b.type === 'text' && b.text) text += `${b.text}\n`;
          else if (b.type === 'tool_use') {
            d.steps++;
            if (b.name === 'TodoWrite' && Array.isArray(b.input?.todos)) d.plan = b.input.todos.map((x) => ({ content: String(x.content || x.activeForm || '').slice(0, 140), status: x.status }));
            else d.lastStep = String(b.input?.description || b.input?.file_path || b.name).slice(0, 120);
            tick();
          }
        }
      } else if (ev.type === 'result') {
        if (ev.subtype !== 'success') d.error = `Fin anormale (${ev.subtype}).`;
      }
    }
    d.review = parseReview(text);
    d.status = 'review';
    d.finishedAt = Date.now();
    if (d.plan.length) d.plan = d.plan.map((x) => ({ ...x, status: 'completed' }));
    notify('delegation', { title: `À valider : ${d.title}`, message: d.review.summary.slice(0, 180) || 'La tâche déléguée est terminée.' });
  } catch (e) {
    d.status = 'failed';
    d.error = abortController.signal.aborted ? (d.error || 'Arrêtée (délai dépassé ou annulée).') : String(e?.message || e);
  } finally {
    clearTimeout(timer);
    live.delete(d.id);
    changed();
    pump();
  }
}
