/*
 * Soufassistant in Home Assistant's Assist (1.10): Siri ("Dis Siri, Assist"),
 * the Apple Watch, CarPlay, the HA app's microphone — no WhatsApp, no Meta.
 *
 * install() writes one package, /config/packages/soufassistant_assist.yaml:
 *   - a rest_command posting the sentence to this app's /assist (on the
 *     Supervisor network, with a shared token the package carries)
 *   - an automation with a conversation trigger on sentences that start with
 *     the assistant's name ("Soufassistant …", "Note …", "Qu'est-ce que j'ai
 *     en retard"), which answers with set_conversation_response
 * then reloads automations and rest_command (no restart needed).
 *
 * answer() runs one short unattended turn: the manager's tools (follow-ups,
 * fiches), reading the house and the workspace, the trust rules (an action on
 * the house is refused: say it out loud instead), and the gas meter tool. The
 * reply is written to be spoken: one to three sentences. Turns within
 * CONTINUE_MS continue the same session, so "et pour Tom ?" works.
 */
import path from 'path';
import { randomBytes, timingSafeEqual } from 'crypto';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { query, tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { writeFileAtomic } from './atomic.js';
import { DATA_DIR, WORK_DIR, SUPERVISOR_URL } from './config.js';
import { MCP_FREE_SETTINGS } from './mcp.js';
import { log } from './log.js';
import { managerTools, MANAGER_TOOLS, managerPrompt } from './manager.js';
import { profilePrompt } from './assistant.js';
import { delegatedCanUseTool } from './delegations.js';
import { workspaceRoot } from './workspace.js';
import { relayTarget } from './whatsapp-relay.js';

const FILE = () => path.join(DATA_DIR, 'assist.json');
const PACKAGE = () => path.join(WORK_DIR, 'packages', 'soufassistant_assist.yaml');
export const CONTINUE_MS = 10 * 60 * 1000;
export const GAS_ENTITY = process.env.GAS_METER_ENTITY || 'input_number.gaz_index_compteur';

let state = null;
function load() {
  if (state) return state;
  try { state = existsSync(FILE()) ? JSON.parse(readFileSync(FILE(), 'utf8')) : {}; } catch { state = {}; }
  if (!state.token) { state.token = randomBytes(24).toString('hex'); save(); }
  return state;
}
function save() { writeFileAtomic(FILE(), JSON.stringify(state)); }

export function checkToken(given) {
  const want = Buffer.from(load().token);
  const got = Buffer.from(String(given || ''));
  return got.length === want.length && timingSafeEqual(got, want);
}

/** The package Home Assistant loads. Pure. */
export function packageYaml({ target, token }) {
  return `# Soufassistant dans Assist (Siri, Apple Watch, CarPlay, app Home Assistant).
# Écrit par Soufassistant (Mon assistant › Siri et Assist) — ne pas modifier à la main.
rest_command:
  soufassistant_assist:
    url: ${target}/assist
    method: POST
    timeout: 90
    content_type: application/json
    headers:
      X-Soufassistant-Token: ${token}
    payload: '{"text": {{ text | tojson }}, "device": {{ device | default("") | tojson }}}'

automation:
  - id: soufassistant_assist
    alias: Soufassistant — Assist
    mode: parallel
    triggers:
      - trigger: conversation
        command:
          - "Soufassistant {demande}"
          - "Souf {demande}"
          - "Assistant {demande}"
          - "Note {demande}"
          - "Rappelle-moi {demande}"
          - "Qu'est-ce que j'ai en retard"
          - "Qu'est-ce que j'ai aujourd'hui"
          - "Compteur gaz {demande}"
    actions:
      - action: rest_command.soufassistant_assist
        data:
          text: "{{ trigger.sentence }}"
          device: "{{ trigger.device_id | default('') }}"
        response_variable: r
      - set_conversation_response: >-
          {{ r.content.reply if (r.status == 200 and r.content is mapping and r.content.reply) else "Soufassistant ne répond pas pour l'instant." }}
`;
}

async function callService(domain, service) {
  const res = await fetch(`${SUPERVISOR_URL}/core/api/services/${domain}/${service}`, {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.SUPERVISOR_TOKEN}`, 'Content-Type': 'application/json' }, body: '{}',
  });
  if (!res.ok) throw new Error(`${domain}.${service}: HTTP ${res.status}`);
}

export async function install() {
  const target = await relayTarget();
  if (!target) return { ok: false, error: 'Adresse de l\'app introuvable (Supervisor injoignable).' };
  writeFileSync(PACKAGE(), packageYaml({ target, token: load().token }));
  const errors = [];
  for (const [d, s] of [['rest_command', 'reload'], ['automation', 'reload']]) {
    try { await callService(d, s); } catch (e) { errors.push(e.message); }
  }
  log('INFO', `assist: package installed → ${target}${errors.length ? ` (${errors.join('; ')})` : ''}`);
  return errors.length ? { ok: false, error: `Installé, mais rechargement incomplet : ${errors.join('; ')}. Redémarre Home Assistant.` } : { ok: true };
}
export function status() { return { installed: existsSync(PACKAGE()), lastAt: load().lastAt || null }; }
export function uninstall() {
  try { writeFileSync(PACKAGE(), '# Soufassistant Assist désactivé\n'); } catch { /* none */ }
  return callService('automation', 'reload').then(() => ({ ok: true }), (e) => ({ ok: false, error: e.message }));
}

// ── The gas meter (the house's own, by voice or photo) ─────────────────────
async function haState(entity) {
  const res = await fetch(`${SUPERVISOR_URL}/core/api/states/${entity}`, { headers: { Authorization: `Bearer ${process.env.SUPERVISOR_TOKEN}` } });
  return res.ok ? res.json() : null;
}
/** Is a new reading plausible against the current index? Pure. */
export function plausible(current, next) {
  return Number.isFinite(next) && next > 0 && (!Number.isFinite(current) || (next >= current - 5 && next <= current + 200));
}
export function houseTools() {
  return [
    tool('gas_meter_set', `Recale l'index du compteur gaz (${GAS_ENTITY}) sur la valeur lue par l'utilisateur ou sur une photo du cadran (m³, décimales comprises). Refuse une valeur trop éloignée de l'index actuel.`,
      { value: z.number().positive() },
      async ({ value }) => {
        const st = await haState(GAS_ENTITY).catch(() => null);
        if (!st) return { isError: true, content: [{ type: 'text', text: `${GAS_ENTITY} introuvable dans Home Assistant.` }] };
        const cur = Number(st.state);
        if (!plausible(cur, value)) return { isError: true, content: [{ type: 'text', text: `Valeur ${value} refusée : l'index actuel est ${cur} m³. Fais confirmer la lecture.` }] };
        const res = await fetch(`${SUPERVISOR_URL}/core/api/services/input_number/set_value`, {
          method: 'POST', headers: { Authorization: `Bearer ${process.env.SUPERVISOR_TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ entity_id: GAS_ENTITY, value }),
        });
        if (!res.ok) return { isError: true, content: [{ type: 'text', text: `Échec : HTTP ${res.status}` }] };
        return { content: [{ type: 'text', text: `Index gaz recalé : ${cur} → ${value} m³ (écart ${(value - cur).toFixed(3)} m³).` }] };
      }),
  ];
}

const VOICE = `## Réponse parlée (Assist)
L'utilisateur te parle par la voix (Siri, montre, voiture) : réponds en une à trois phrases courtes, sans Markdown, sans liste, sans emoji, faciles à écouter. Agis d'abord (suivis, fiches, compteur gaz), puis dis ce que tu as fait. Tu ne peux pas agir sur la maison (lumières, volets…) d'ici : dis-lui de le demander directement à Assist. Une phrase commençant par « Note » ou « Rappelle-moi » est un suivi à enregistrer.`;

export async function answer(text, { now = Date.now() } = {}) {
  const s = load();
  const sentence = String(text || '').replace(/^(soufassistant|souf|assistant)[,\s]+/i, '').trim();
  if (!sentence) return 'Je t\'écoute.';
  const resume = s.sessionId && now - (s.lastAt || 0) < CONTINUE_MS ? s.sessionId : null;
  const abortController = new AbortController();
  const timer = setTimeout(() => abortController.abort(), 80000);
  const ctx = { key: () => s.sessionId || 'assist', confidential: false, reveal: false };
  const server = createSdkMcpServer({ name: 'soufassistant', version: '1.0.0', tools: [...managerTools(ctx), ...houseTools()] });
  let reply = '';
  try {
    const q = query({
      prompt: sentence,
      options: {
        cwd: WORK_DIR, abortController, model: 'sonnet', settings: MCP_FREE_SETTINGS, maxTurns: 8,
        tools: ['Read', 'Glob', 'Grep', 'Bash'], mcpServers: { soufassistant: server },
        allowedTools: [...MANAGER_TOOLS, 'gas_meter_set'].map((n) => `mcp__soufassistant__${n}`),
        canUseTool: delegatedCanUseTool(workspaceRoot()),
        systemPrompt: { type: 'preset', preset: 'claude_code', append: [VOICE, managerPrompt({}), profilePrompt({})].filter(Boolean).join('\n\n') },
        ...(resume ? { resume } : {}),
      },
    });
    for await (const ev of q) {
      if (ev.type === 'system' && ev.subtype === 'init' && ev.session_id) s.sessionId = ev.session_id;
      else if (ev.type === 'assistant') { reply = ''; for (const b of ev.message?.content || []) if (b.type === 'text') reply += b.text; }
    }
  } finally { clearTimeout(timer); }
  s.lastAt = now;
  save();
  return reply.replace(/[*_#`>]/g, '').replace(/\s+/g, ' ').trim() || 'C\'est fait.';
}

export function registerAssistRoutes(app, express) {
  app.post('/assist', express.json({ limit: '64kb' }), async (req, res) => {
    if (!checkToken(req.get('X-Soufassistant-Token'))) return res.status(403).json({ error: 'forbidden' });
    try { res.json({ reply: await answer(req.body?.text) }); }
    catch (e) { log('WARN', `assist: ${e.message}`); res.json({ reply: 'Je n\'ai pas pu traiter ta demande. Réessaie dans l\'app.' }); }
  });
  app.get('/api/assist/status', (_req, res) => res.json(status()));
  app.post('/api/assist/install', async (_req, res) => res.json(await install()));
  app.post('/api/assist/uninstall', async (_req, res) => res.json(await uninstall()));
}
