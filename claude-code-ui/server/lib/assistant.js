/*
 * What makes the assistant personal (1.10):
 *
 *   recipes    reusable prompts ("/mom", "/relance"…), typed with "/" in the
 *              composer or picked from ✚ › Modèles — seeded with the jobs the
 *              user does most, editable, new ones saved from a message
 *   profile    "Ce que je sais de toi": role, team, managers and the tone for
 *              each, clients, writing style, standing rules — one page the user
 *              reads and edits, added to every run's system prompt
 *   feedback   👍 / 👎 + a reason under a reply; a reason given repeatedly
 *              becomes a learned preference ("plus court") in the same section
 *   rewrite    "Reformuler" on a selection: one quick model call, no tools,
 *              names masked first when the conversation is confidential
 *
 * Kept in /data (never the Drive). The profile holds real names (colleagues),
 * so a confidential run gets it through the vault's mask.
 */
import { randomUUID } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { writeFileAtomic } from './atomic.js';
import { DATA_DIR, WORK_DIR } from './config.js';
import { MCP_FREE_SETTINGS } from './mcp.js';
import { broadcast } from './broadcast.js';
import * as vault from './vault.js';

const FILE = () => path.join(DATA_DIR, 'assistant.json');

export const SEED_RECIPES = [
  { slug: 'mom', name: 'Compte rendu (MoM)', cat: 'après', text: 'Fais le compte rendu (MoM) de cette réunion à partir du transcript ou de mes notes ci-dessous : contexte en 3 lignes, décisions, actions (qui / quoi / quand), points ouverts. Enregistre les actions comme suivis.\n\n…' },
  { slug: 'relance', name: 'Relance', cat: 'après', text: 'Rédige une relance courtoise mais ferme pour : … (à qui, quoi, depuis quand). Dans la langue de nos derniers échanges.' },
  { slug: 'challenge', name: 'Challenger une offre', cat: 'avant', text: 'Challenge cette offre comme le ferait un acheteur exigeant puis mon N+1 : prix, périmètre, risques, hypothèses fragiles, ce qui manque. Termine par les 5 corrections prioritaires.\n\n…' },
  { slug: 'gonogo', name: 'Go / No-Go marché', cat: 'avant', text: 'Analyse ce marché / cette demande et donne-moi un Go / No-Go argumenté : adéquation avec nos offres, critères de sélection, références nécessaires, charge, risques, chances. Puis la checklist des pièces.\n\n…' },
  { slug: 'n2', name: 'Message à mon N+2', cat: 'pendant', text: 'Reformule ce message pour mon N+2 : très professionnel, factuel, court, orienté décision, sans me dévaloriser.\n\n…' },
  { slug: 'point-n1', name: 'Point avec mon N+1', cat: 'avant', text: 'Prépare mon point avec mon N+1 : ce qui a avancé, ce qui bloque, les décisions que j\'attends de lui, à partir de mes suivis et des conversations de la semaine.' },
  { slug: 'arguments', name: 'Arguments ligne par ligne', cat: 'avant', text: 'Je présente cette offre au client. Donne-moi, ligne par ligne, l\'argument de valeur et la réponse à l\'objection probable.\n\n…' },
  { slug: 'gaz', name: 'Relevé du compteur gaz', cat: 'maison', text: 'Voici une photo de mon compteur gaz : lis l\'index (m³, avec les décimales), puis recale input_number.gaz_index_compteur sur cette valeur et dis-moi l\'écart avec l\'index calculé.' },
];

export const PROFILE_SECTIONS = [
  ['role', 'Mon rôle', 'Poste, entité, périmètre, ce sur quoi je suis évalué.'],
  ['team', 'Mon équipe', 'Les personnes, leur rôle, ce que je leur délègue.'],
  ['managers', 'Mes managers et le ton', 'N+1, N+2, C-levels : qui, ce qu\'ils attendent, le ton à prendre avec chacun.'],
  ['clients', 'Clients et projets actifs', 'En pseudonymes : où on en est, l\'enjeu.'],
  ['style', 'Mon style d\'écriture', 'FR / NL / EN : longueur, tutoiement, formules que j\'aime ou que j\'évite.'],
  ['rules', 'Mes règles', 'Ce qui doit toujours être respecté (charte, Arial, pas de signature en pied de page…).'],
];
export const REASONS = { long: 'plus court', tone: 'un autre ton', wrong: 'plus exact (vérifier)', vague: 'plus concret', good: null };
const LEARN_AFTER = 3;          // the same reason this many times (of the last 30) → a preference

let state = null;
function load() {
  if (state) return state;
  try { state = existsSync(FILE()) ? JSON.parse(readFileSync(FILE(), 'utf8')) : {}; } catch { state = {}; }
  state.recipes ||= SEED_RECIPES.map((r) => ({ id: randomUUID().slice(0, 8), ...r, seed: true }));
  state.profile ||= {};
  state.feedback ||= [];
  return state;
}
function save() { writeFileAtomic(FILE(), JSON.stringify(state, null, 1)); }
export function reset() { state = null; }

// ── Recipes ─────────────────────────────────────────────────────────────────
export const slugify = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
export function recipes() { return load().recipes; }
export function recipesMessage() { return { type: 'recipes', recipes: recipes() }; }
export function saveRecipe(input) {
  const s = load();
  const name = String(input?.name || '').trim().slice(0, 60);
  const text = String(input?.text || '').trim().slice(0, 6000);
  if (!name || !text) throw new Error('Un nom et un texte sont requis.');
  let slug = slugify(input.slug || name) || 'modele';
  const taken = (x) => s.recipes.some((r) => r.slug === x && r.id !== input.id);
  for (let i = 2; taken(slug); i++) slug = `${slugify(input.slug || name)}-${i}`;
  const cat = ['avant', 'pendant', 'après', 'maison', 'autre'].includes(input.cat) ? input.cat : 'autre';
  const existing = input.id && s.recipes.find((r) => r.id === input.id);
  if (existing) Object.assign(existing, { name, text, slug, cat });
  else s.recipes.push({ id: randomUUID().slice(0, 8), name, text, slug, cat });
  save();
  broadcast(recipesMessage());
}
export function deleteRecipe(id) {
  const s = load();
  s.recipes = s.recipes.filter((r) => r.id !== id);
  save();
  broadcast(recipesMessage());
}

// ── Profile ─────────────────────────────────────────────────────────────────
export function profile() { return load().profile; }
export function profileMessage() { return { type: 'profile', profile: profile(), sections: PROFILE_SECTIONS, learned: learned() }; }
export function saveProfile(p = {}) {
  const s = load();
  for (const [id] of PROFILE_SECTIONS) if (typeof p[id] === 'string') s.profile[id] = p[id].slice(0, 4000);
  save();
  broadcast(profileMessage());
}

// ── Feedback ────────────────────────────────────────────────────────────────
export function addFeedback({ value, reason, sessionId, excerpt } = {}) {
  if (!['up', 'down'].includes(value)) throw new Error('value: up | down');
  const s = load();
  s.feedback.push({ at: Date.now(), value, reason: reason in REASONS ? reason : null, sessionId: sessionId || null, excerpt: String(excerpt || '').slice(0, 160) });
  s.feedback = s.feedback.slice(-200);
  save();
  broadcast(profileMessage());
}
/** Reasons given at least LEARN_AFTER times among the last 30 votes → what the replies should be. Pure on the list. */
export function learned(list = load().feedback) {
  const recent = list.slice(-30).filter((f) => f.value === 'down' && f.reason && REASONS[f.reason]);
  const n = {};
  for (const f of recent) n[f.reason] = (n[f.reason] || 0) + 1;
  return Object.entries(n).filter(([, c]) => c >= LEARN_AFTER).map(([r, c]) => ({ reason: r, wish: REASONS[r], count: c }));
}

/** The system-prompt section: the profile and the learned preferences. Masked for a confidential run. */
export function profilePrompt({ confidential = false } = {}) {
  const p = profile();
  const parts = PROFILE_SECTIONS.filter(([id]) => (p[id] || '').trim()).map(([id, title]) => `**${title}** — ${p[id].trim()}`);
  const prefs = learned();
  if (prefs.length) parts.push(`**Appris de ses retours** — ses réponses doivent être ${prefs.map((x) => x.wish).join(', ')} (retour répété).`);
  if (!parts.length) return '';
  let text = `## Ce que tu sais de l'utilisateur (page « Ce que je sais de toi », qu'il tient à jour)\n${parts.join('\n')}`;
  if (confidential) { try { text = vault.mask(text, { learn: false }); } catch { /* locked: the strict guard still applies */ } }
  return text;
}

// ── One quick model call (rewrite, profile draft) ───────────────────────────
export async function quick(prompt, { system, model = 'sonnet', timeout = 60000 } = {}) {
  const abortController = new AbortController();
  const timer = setTimeout(() => abortController.abort(), timeout);
  let out = '';
  try {
    const q = query({ prompt, options: { cwd: WORK_DIR, abortController, model, persistSession: false, settings: MCP_FREE_SETTINGS, tools: [], settingSources: [], plugins: [], maxTurns: 1, systemPrompt: system } });
    for await (const ev of q) if (ev.type === 'assistant') for (const b of ev.message?.content || []) if (b.type === 'text') out += b.text;
  } finally { clearTimeout(timer); }
  return out.trim();
}

export const STYLES = {
  diplomate: 'plus diplomate et nuancé, sans perdre le fond',
  ferme: 'plus ferme et direct, courtois',
  court: 'deux fois plus court, l\'essentiel seulement',
  clevel: 'pour un C-level : orienté décision et impact, trois phrases au plus',
  nl: 'en néerlandais professionnel (Belgique)',
  en: 'en anglais professionnel',
  fr: 'en français professionnel',
};

/** Rewrite a passage in a style. Confidential: names are masked before and revealed after. */
export async function rewrite({ text, style, confidential = false }) {
  const how = STYLES[style];
  if (!how) throw new Error('Style inconnu.');
  let src = String(text || '').trim().slice(0, 8000);
  if (!src) throw new Error('Rien à reformuler.');
  if (confidential) src = vault.mask(src, { learn: true });
  const p = profilePrompt({ confidential });
  const out = await quick(`Réécris ce texte ${how}. Garde le sens, les faits, les chiffres et les noms (pseudonymes compris) tels quels. Réponds par le texte seul, sans guillemets ni commentaire.\n\n"""\n${src}\n"""`, {
    system: `Tu réécris des textes professionnels pour l'utilisateur, dans sa voix.${p ? `\n\n${p}` : ''}`,
  });
  return confidential ? vault.reveal(out) : out;
}

/**
 * A first draft of the profile from what the app already knows: the
 * auto-memory, the roles, the user's CLAUDE.md. The user reviews it before
 * saving (the panel fills the fields, nothing is saved here).
 */
export async function autofill() {
  const { listMemory } = await import('./memory.js');
  const { listRoles } = await import('./roles.js');
  const facts = (listMemory().facts || []).map((f) => `- ${f.title}: ${f.description} ${String(f.body || '').slice(0, 400)}`).join('\n');
  const roles = listRoles().map((r) => `- ${r.name}: ${String(r.context || r.description || '').slice(0, 600)}`).join('\n');
  let claude = '';
  try { claude = readFileSync(path.join(WORK_DIR, 'CLAUDE.md'), 'utf8').slice(0, 5000); } catch { /* none */ }
  const current = PROFILE_SECTIONS.map(([id, title]) => `${title} : ${profile()[id] || '—'}`).join('\n');
  const out = await quick(`Voici ce que l'assistant sait déjà de l'utilisateur.

Mémoire :
${facts || '—'}

Rôles (casquettes) :
${roles || '—'}

Instructions (CLAUDE.md) :
${claude || '—'}

Profil actuel :
${current}

Rédige le profil, en français, en complétant sans inventer (laisse vide ce qui est inconnu). Réponds en JSON seul : {${PROFILE_SECTIONS.map(([id]) => `"${id}": "…"`).join(', ')}}. Chaque valeur : 1 à 5 lignes, concrètes. Clients et projets : en pseudonymes seulement.`, { system: 'Tu tiens la fiche personnelle d\'un assistant professionnel.', timeout: 90000 });
  const m = /\{[\s\S]*\}/.exec(out);
  if (!m) throw new Error('Brouillon illisible, réessaie.');
  const draft = JSON.parse(m[0]);
  return Object.fromEntries(PROFILE_SECTIONS.map(([id]) => [id, String(draft[id] || profile()[id] || '').slice(0, 4000)]));
}
