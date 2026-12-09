/*
 * The portability test — Hub › Modèle › Tester.
 *
 * Five small, typical requests sent through engine.js to whichever model is
 * active, each checked mechanically (did it answer, use the right tool, find
 * the right thing). Run it after switching provider — or before having to —
 * to know what will still work, instead of finding out on the day.
 *
 * Read-only by construction: canUseTool allows reading, `ha-tools` read
 * commands, skills and recall over past conversations, and denies the rest.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { query, createSdkMcpServer } from './engine.js';
import { PLUGINS, PORTABILITY_FILE, WORK_DIR } from './config.js';
import { MCP_FREE_SETTINGS } from './mcp.js';
import { writeFileAtomic } from './atomic.js';
import { recallTools } from './internal-tools.js';
import { describe as describeProvider } from './provider.js';
import { log } from './log.js';

const CHECK_TIMEOUT_MS = parseInt(process.env.PORTABILITY_TIMEOUT_MS || '180000', 10);
const READ_COMMANDS = /^\s*ha-tools\s+(state|states-filter|entities|template|history|device-health)\b/;

/** Each check: the prompt, and what its answer must show. `code` is the file check's secret. */
export function checks(code, file) {
  const used = (r, re) => r.tools.some((t) => re.test(t.name));
  return [
    { id: 'reply', label: 'Répondre simplement', prompt: 'Réponds uniquement par le mot : PRÊT',
      pass: (r) => /pr[êe]t/i.test(r.text) },
    { id: 'file', label: 'Lire un fichier', prompt: `Lis le fichier ${file} et réponds uniquement par le code qu'il contient.`,
      pass: (r) => r.tools.length > 0 && r.text.includes(code) },
    { id: 'ha', label: 'Utiliser ha-tools (Home Assistant)', prompt: 'Exécute la commande `ha-tools state sun.sun` dans le terminal et réponds uniquement par l\'état obtenu.',
      pass: (r) => used(r, /^Bash$/) && /(above|below)_horizon/.test(r.text) },
    { id: 'tools', label: 'Utiliser un outil de Soufassistant', prompt: 'Utilise l\'outil search_conversations pour chercher « Home Assistant », puis réponds uniquement par le nombre de conversations trouvées.',
      pass: (r) => used(r, /search_conversations$/) && /\d/.test(r.text) },
    { id: 'skill', label: 'Connaître ses skills', prompt: 'Sans utiliser d\'outil : quelle skill utiliserais-tu pour écrire une automatisation Home Assistant en YAML ? Réponds uniquement par son nom exact.',
      pass: (r) => /homeassistant-config/.test(r.text) },
  ];
}

const state = { running: false, current: null, report: null };

export function load() {
  try { state.report = JSON.parse(readFileSync(PORTABILITY_FILE, 'utf8')); } catch {}
}
export const status = () => ({ running: state.running, current: state.current, report: state.report });

function canUseTool(name, input) {
  const ok = name === 'Read' || name === 'Glob' || name === 'Grep' || name === 'Skill' || /search_conversations$|read_conversation$/.test(name)
    || (name === 'Bash' && READ_COMMANDS.test(String(input?.command || '')) && !/[;&|`$><]/.test(String(input?.command || '')));
  return Promise.resolve(ok ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'Test de portabilité : seule la lecture est permise.' });
}

async function runOne(check) {
  const started = Date.now();
  const abortController = new AbortController();
  const timer = setTimeout(() => abortController.abort(), CHECK_TIMEOUT_MS);
  const r = { text: '', tools: [], error: null };
  try {
    const tools = recallTools({ key: () => 'portability' });
    const q = query({ prompt: check.prompt, options: {
      cwd: WORK_DIR, abortController, plugins: PLUGINS, settings: MCP_FREE_SETTINGS, persistSession: false, maxTurns: 6,
      canUseTool, mcpServers: { soufassistant: createSdkMcpServer({ name: 'soufassistant', version: '1.0.0', tools }) },
    } });
    for await (const ev of q) {
      if (ev.type === 'assistant') {
        for (const b of ev.message?.content || []) {
          if (b.type === 'text' && b.text) r.text += b.text;
          if (b.type === 'tool_use') r.tools.push({ name: b.name, input: b.input });
        }
      } else if (ev.type === 'result') {
        if (ev.subtype !== 'success') r.error = ev.subtype;
        if (typeof ev.result === 'string' && !r.text.includes(ev.result)) r.text += `\n${ev.result}`;
      }
    }
  } catch (e) {
    r.error = abortController.signal.aborted ? 'trop long (délai dépassé)' : (e.message || String(e));
  } finally { clearTimeout(timer); }
  const ok = !r.error && check.pass(r);
  const answer = r.text.trim().replace(/\s+/g, ' ').slice(0, 160);
  return { id: check.id, label: check.label, ok, ms: Date.now() - started,
    detail: r.error ? `Erreur : ${r.error.slice(0, 300)}` : `${r.tools.length ? `Outils : ${[...new Set(r.tools.map((t) => t.name))].join(', ')}. ` : ''}Réponse : ${answer || '(vide)'}` };
}

/** Start a run in the background (one at a time). `onDone(report)` is called at the end. */
export function start(onDone = () => {}) {
  if (state.running) return { ok: false, error: 'Un test est déjà en cours.' };
  state.running = true;
  (async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'portabilite-'));
    const code = `ORCHIDEE-${Math.floor(1000 + Math.random() * 9000)}`;
    const file = path.join(dir, 'code.txt');
    writeFileSync(file, `Code de vérification : ${code}\n`);
    const provider = describeProvider();
    const results = [];
    try {
      for (const c of checks(code, file)) {
        state.current = c.label;
        results.push(await runOne(c));
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
      state.report = { at: Date.now(), provider, passed: results.filter((x) => x.ok).length, total: results.length, results };
      state.running = false;
      state.current = null;
      try { writeFileAtomic(PORTABILITY_FILE, JSON.stringify(state.report, null, 2)); } catch {}
      log('INFO', `portability: ${provider} — ${state.report.passed}/${state.report.total}`);
      onDone(state.report);
    }
  })().catch((e) => { state.running = false; log('WARN', `portability: ${e.message}`); });
  return { ok: true, running: true };
}
