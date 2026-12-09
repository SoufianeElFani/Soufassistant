/*
 * Which AI model the assistant runs on — Hub › Modèle.
 *
 *   claude     the signed-in Claude subscription (or the app's API key): nothing changes
 *   anthropic  any endpoint that speaks Anthropic's API — OpenRouter (hundreds of
 *              models, free ones included), DeepSeek, Kimi, GLM, Ollama…
 *   litellm    the built-in gateway (gateway.js) for providers that do not —
 *              OpenAI, Azure OpenAI, Gemini, Mistral, Bedrock, Vertex…
 *
 * Every role has one model: `main` (conversations, Assist, delegations…) and
 * `fast` (titles, memory review). Whatever a caller asks for — a Claude id the
 * browser remembered, `sonnet`, `haiku` — is mapped onto those two by
 * mapModel(), so no caller needs to know which provider is active.
 *
 * The switch itself is the Claude Code CLI's own: ANTHROPIC_BASE_URL and the
 * ANTHROPIC_DEFAULT_*_MODEL variables, handed to each query by engine.js.
 * Keys are stored 0600 under /data and never sent to the browser.
 */
import { chmodSync, existsSync, readFileSync } from 'fs';
import { PROVIDER_FILE } from './config.js';
import { writeFileAtomic } from './atomic.js';
import * as gateway from './gateway.js';
import { log } from './log.js';

export const KINDS = ['claude', 'anthropic', 'litellm'];
export const ROLES = ['main', 'fast'];

/** Starting points offered in the Hub; every field stays editable. */
export const PRESETS = [
  { id: 'claude', kind: 'claude', label: 'Claude (abonnement actuel)' },
  { id: 'openrouter', kind: 'anthropic', label: 'OpenRouter — Gemini, GPT, Llama, Qwen, modèles gratuits…',
    baseUrl: 'https://openrouter.ai/api', main: 'google/gemini-2.5-pro', fast: 'google/gemini-2.5-flash',
    help: 'Clé sur openrouter.ai/keys. Un modèle gratuit se termine par « :free » (quota journalier limité).' },
  { id: 'deepseek', kind: 'anthropic', label: 'DeepSeek (peu cher)',
    baseUrl: 'https://api.deepseek.com/anthropic', main: 'deepseek-chat', fast: 'deepseek-chat', contextTokens: 128000,
    help: 'Clé sur platform.deepseek.com.' },
  { id: 'ollama', kind: 'anthropic', label: 'Ollama (modèles locaux, sur un autre PC)',
    baseUrl: 'http://192.168.0.x:11434', main: 'qwen3-coder', fast: 'qwen3-coder',
    help: 'Ollama 0.14 ou plus récent, sur une machine avec une carte graphique. Clé : n\'importe quel texte.' },
  { id: 'anthropic-custom', kind: 'anthropic', label: 'Autre adresse compatible Anthropic',
    help: 'Toute passerelle qui accepte /v1/messages (passerelle d\'entreprise, LiteLLM externe…).' },
  { id: 'openai', kind: 'litellm', label: 'OpenAI (ChatGPT)', main: 'openai/gpt-5', fast: 'openai/gpt-5-mini',
    help: 'Clé sur platform.openai.com (l\'abonnement ChatGPT ne donne pas de clé d\'API).' },
  { id: 'gemini', kind: 'litellm', label: 'Google Gemini', main: 'gemini/gemini-2.5-pro', fast: 'gemini/gemini-2.5-flash',
    help: 'Clé gratuite sur aistudio.google.com (quota limité).' },
  { id: 'azure', kind: 'litellm', label: 'Azure OpenAI (entreprise)', main: 'azure/<nom-du-déploiement>', fast: 'azure/<nom-du-déploiement>',
    apiVersion: '2025-04-01-preview', help: 'Adresse, clé et nom du déploiement : fournis par ton IT.' },
  { id: 'litellm-custom', kind: 'litellm', label: 'Autre fournisseur (via LiteLLM)',
    help: 'Nom de modèle au format LiteLLM « fournisseur/modèle » — voir docs.litellm.ai/docs/providers.' },
];

const blank = () => ({ kind: 'claude', preset: 'claude', baseUrl: '', apiKey: '', contextTokens: 0, roles: { main: {}, fast: {} } });
let cfg = blank();

const clean = (s, max = 300) => String(s ?? '').trim().slice(0, max);

/** Configured enough to send a query somewhere other than Claude. */
export function active() {
  if (cfg.kind === 'anthropic') return !!(cfg.baseUrl && cfg.roles.main?.model);
  if (cfg.kind === 'litellm') return !!cfg.roles.main?.model;
  return false;
}

export function load() {
  try {
    const d = JSON.parse(readFileSync(PROVIDER_FILE, 'utf8'));
    cfg = { ...blank(), ...d, roles: { main: { ...d.roles?.main }, fast: { ...d.roles?.fast } } };
  } catch { cfg = blank(); }
  apply();
}

function apply() {
  if (cfg.kind === 'litellm' && active()) {
    const fast = cfg.roles.fast?.model ? cfg.roles.fast : cfg.roles.main;
    // A role without its own key or address shares the main one.
    const withMain = (r) => ({ ...r, apiKey: r.apiKey || cfg.apiKey, apiBase: r.apiBase || cfg.baseUrl, apiVersion: r.apiVersion || cfg.roles.main.apiVersion });
    gateway.start({ main: withMain(cfg.roles.main), fast: withMain(fast) });
  } else {
    gateway.stop();
  }
  if (cfg.kind !== 'claude') log('INFO', `model provider: ${cfg.preset} (${cfg.kind}) main=${cfg.roles.main?.model || '?'}${active() ? '' : ' — incomplete, staying on Claude'}`);
}

const tail = (k) => (k ? `…${k.slice(-4)}` : '');

/** What the browser sees: everything but the keys. */
export function publicView() {
  return {
    ok: true,
    kind: cfg.kind, preset: cfg.preset, baseUrl: cfg.baseUrl, contextTokens: cfg.contextTokens || 0, active: active(),
    hasKey: !!cfg.apiKey, keyTail: tail(cfg.apiKey),
    roles: Object.fromEntries(ROLES.map((r) => [r, {
      model: cfg.roles[r]?.model || '', apiBase: cfg.roles[r]?.apiBase || '', apiVersion: cfg.roles[r]?.apiVersion || '',
      hasKey: !!cfg.roles[r]?.apiKey,
    }])),
    presets: PRESETS,
    gateway: gateway.status(),
  };
}

/**
 * Save from the Hub form. An empty key keeps the stored one (the browser never
 * has it); `clearKey` forgets it.
 */
export function save(body = {}) {
  const kind = KINDS.includes(body.kind) ? body.kind : 'claude';
  const next = blank();
  next.kind = kind;
  next.preset = clean(body.preset, 40) || kind;
  if (kind !== 'claude') {
    next.baseUrl = clean(body.baseUrl);
    if (next.baseUrl && !/^https?:\/\//.test(next.baseUrl)) throw new Error('L\'adresse doit commencer par http:// ou https://');
    next.baseUrl = next.baseUrl.replace(/\/+$/, '');
    const ctx = parseInt(body.contextTokens, 10);
    next.contextTokens = Number.isFinite(ctx) && ctx >= 8000 && ctx <= 10_000_000 ? ctx : 0;
    next.apiKey = body.clearKey ? '' : (clean(body.apiKey, 500) || (cfg.kind === kind ? cfg.apiKey : ''));
    for (const r of ROLES) {
      const b = body.roles?.[r] || {};
      const old = cfg.roles[r] || {};
      next.roles[r] = { model: clean(b.model, 200), apiBase: clean(b.apiBase), apiVersion: clean(b.apiVersion, 40),
        apiKey: clean(b.apiKey, 500) || (cfg.kind === kind ? old.apiKey || '' : '') };
    }
    if (!next.roles.main.model) throw new Error('Indique au moins le modèle principal.');
    if (kind === 'anthropic' && !next.baseUrl) throw new Error('Indique l\'adresse du fournisseur.');
  }
  cfg = next;
  writeFileAtomic(PROVIDER_FILE, JSON.stringify(cfg, null, 2));
  try { chmodSync(PROVIDER_FILE, 0o600); } catch {}
  apply();
  return publicView();
}

export const providerFileExists = () => existsSync(PROVIDER_FILE);

/** The model name a role is asked for under the active provider. */
function roleModel(role) {
  if (cfg.kind === 'litellm') return role; // the gateway's own names
  return (role === 'fast' && cfg.roles.fast?.model) || cfg.roles.main.model;
}

/**
 * Any model a caller passes → one the active provider has. Claude ids and the
 * CLI's aliases become a role; anything else (a model picked from this
 * provider's own catalog) passes through. Pure given the config.
 */
export function mapModel(model) {
  if (!active() || !model) return model;
  const m = String(model).toLowerCase();
  if (m === 'main' || m === 'fast') return roleModel(m);
  if (/haiku/.test(m)) return roleModel('fast');
  if (/^(claude|opus|sonnet|fable|default|best|opusplan)/.test(m)) return roleModel('main');
  return model;
}

/** The model picker's list under the active provider (null: use the CLI's own). */
export function catalog() {
  if (!active()) return null;
  const main = cfg.roles.main.model;
  const fast = cfg.roles.fast?.model;
  const rows = [{ value: roleModel('main'), displayName: main, description: 'Modèle principal' }];
  if (fast && fast !== main) rows.push({ value: roleModel('fast'), displayName: fast, description: 'Modèle rapide' });
  return rows;
}

/**
 * The environment a query runs with under the active provider (merged over the
 * caller's by engine.js). Empty on Claude, so nothing changes there.
 */
export function providerEnv() {
  if (!active()) return {};
  const viaGateway = cfg.kind === 'litellm';
  const main = roleModel('main');
  const fast = roleModel('fast');
  return {
    ANTHROPIC_BASE_URL: viaGateway ? gateway.GATEWAY_URL : cfg.baseUrl,
    ANTHROPIC_AUTH_TOKEN: viaGateway ? gateway.masterKey() : (cfg.apiKey || 'none'),
    // Set but empty: the app option's Anthropic key must not be sent elsewhere.
    ANTHROPIC_API_KEY: '',
    ANTHROPIC_MODEL: main,
    ANTHROPIC_DEFAULT_OPUS_MODEL: main,
    ANTHROPIC_DEFAULT_SONNET_MODEL: main,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: fast,
    ANTHROPIC_SMALL_FAST_MODEL: fast,
    CLAUDE_CODE_SUBAGENT_MODEL: main,
    // No telemetry, error reports or update checks to Anthropic while on someone else's model.
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    // The CLI cannot know another model's context window: it assumes 200k unless told,
    // and compacts against that. No 1M-context variants of Claude models either.
    CLAUDE_CODE_DISABLE_1M_CONTEXT: '1',
    ...(cfg.contextTokens ? { CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(cfg.contextTokens) } : {}),
  };
}

/** One line for logs and the portability report. */
export const describe = () => (active() ? `${cfg.preset} · ${cfg.roles.main.model}` : 'Claude');
