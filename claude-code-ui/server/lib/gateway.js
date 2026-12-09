/*
 * The built-in LiteLLM gateway: lets the agent run on models that do not speak
 * Anthropic's API (OpenAI, Azure OpenAI, Gemini, Mistral, Bedrock, Vertex…).
 *
 * Claude Code talks to it as if it were Anthropic (ANTHROPIC_BASE_URL, see
 * provider.js); LiteLLM translates /v1/messages to the real provider. Two
 * model names exist behind it, `main` and `fast`, so swapping a provider
 * never changes what the agent asks for.
 *
 * Installed on first use into a venv under /data (persists across upgrades,
 * excluded from backups), like the ESPHome toolchain: users who stay on
 * Claude never carry it. Listens on loopback only.
 *
 * This module knows nothing about provider.js — it is handed a config and
 * starts or stops; provider.js decides when.
 */
import { spawn } from 'child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { randomBytes } from 'crypto';
import path from 'path';
import { GATEWAY_DIR, GATEWAY_PORT } from './config.js';
import { log } from './log.js';

export const GATEWAY_URL = `http://127.0.0.1:${GATEWAY_PORT}`;
const SETUP = process.env.GATEWAY_SETUP || '/opt/scripts/litellm-setup.sh';
const BIN = () => process.env.GATEWAY_BIN || path.join(GATEWAY_DIR, 'venv', 'bin', 'litellm');
const MARKER = () => path.join(GATEWAY_DIR, '.installed');
const KEY_FILE = () => path.join(GATEWAY_DIR, 'master-key');
const CONFIG = () => path.join(GATEWAY_DIR, 'config.yaml');
// LiteLLM takes about a minute to import on the Green, longer when the box is busy.
const START_TIMEOUT_MS = parseInt(process.env.GATEWAY_START_TIMEOUT_MS || '300000', 10);

// phase: off | installing | starting | running | error
const g = { phase: 'off', error: null, proc: null, wanted: null, restarts: 0, installing: null };

export const installed = () => existsSync(MARKER()) && existsSync(BIN());
export const status = () => ({ phase: g.phase, error: g.error, installed: installed(), url: GATEWAY_URL });

/** The key Claude Code presents to the gateway (LiteLLM wants an sk- prefix). */
export function masterKey() {
  try { return readFileSync(KEY_FILE(), 'utf8').trim(); } catch {}
  mkdirSync(GATEWAY_DIR, { recursive: true });
  const key = `sk-${randomBytes(24).toString('hex')}`;
  writeFileSync(KEY_FILE(), key);
  try { chmodSync(KEY_FILE(), 0o600); } catch {}
  return key;
}

/**
 * LiteLLM's config. JSON is valid YAML, so no YAML writer is needed. Keys stay
 * out of the file: they reach the process as environment variables.
 * Pure — exported for the tests.
 */
export function gatewayConfig(roles) {
  const model_list = [];
  for (const [name, r] of Object.entries(roles)) {
    if (!r?.model) continue;
    const params = { model: r.model };
    if (r.apiKey) params.api_key = `os.environ/SOUF_LLM_KEY_${name.toUpperCase()}`;
    if (r.apiBase) params.api_base = r.apiBase;
    if (r.apiVersion) params.api_version = r.apiVersion;
    model_list.push({ model_name: name, litellm_params: params });
  }
  return {
    model_list,
    // A Claude Code request carries Anthropic-only parameters (thinking, cache
    // control…): drop the ones a given provider does not take instead of failing.
    // chat/completions rather than OpenAI's Responses API for /v1/messages: every
    // OpenAI-compatible endpoint has the former (a company gateway may lack the latter).
    litellm_settings: { drop_params: true, telemetry: false, use_chat_completions_url_for_anthropic_messages: true },
    general_settings: { master_key: 'os.environ/SOUF_LLM_MASTER_KEY' },
  };
}

function install() {
  if (g.installing) return g.installing;
  g.phase = 'installing';
  g.error = null;
  log('INFO', 'gateway: installing LiteLLM (first use, a few minutes)…');
  g.installing = new Promise((resolve) => {
    const p = spawn('bash', [SETUP], { env: { ...process.env, GATEWAY_DIR }, stdio: 'ignore' });
    p.on('exit', (code) => { g.installing = null; resolve(code === 0 && installed()); });
    p.on('error', () => { g.installing = null; resolve(false); });
  });
  return g.installing;
}

async function healthy() {
  try {
    const r = await fetch(`${GATEWAY_URL}/health/liveliness`, { signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch { return false; }
}

async function launch() {
  const roles = g.wanted;
  if (!roles) return;
  if (!installed() && !(await install())) {
    g.phase = 'error';
    g.error = `Installation de LiteLLM impossible — voir ${path.join(GATEWAY_DIR, 'setup.log')}.`;
    log('WARN', `gateway: ${g.error}`);
    return;
  }
  if (g.wanted !== roles) return; // changed or stopped while installing
  writeFileSync(CONFIG(), JSON.stringify(gatewayConfig(roles), null, 2));
  const env = { ...process.env, SOUF_LLM_MASTER_KEY: masterKey() };
  for (const [name, r] of Object.entries(roles)) if (r?.apiKey) env[`SOUF_LLM_KEY_${name.toUpperCase()}`] = r.apiKey;
  g.phase = 'starting';
  g.error = null;
  const proc = spawn(BIN(), ['--config', CONFIG(), '--host', '127.0.0.1', '--port', String(GATEWAY_PORT), '--num_workers', '1'],
    { env, stdio: ['ignore', 'pipe', 'pipe'] });
  g.proc = proc;
  let tail = '';
  const keep = (c) => { tail = (tail + c.toString()).slice(-2000); };
  proc.stdout.on('data', keep);
  proc.stderr.on('data', keep);
  proc.on('exit', (code) => {
    if (g.proc !== proc) return;
    g.proc = null;
    if (!g.wanted) { g.phase = 'off'; return; }
    g.phase = 'error';
    g.error = `LiteLLM s'est arrêté (code ${code}). ${tail.trim().split('\n').slice(-3).join(' ')}`.trim();
    log('WARN', `gateway: ${g.error}`);
    if (g.restarts++ < 5) setTimeout(() => { if (g.wanted === roles && !g.proc) launch(); }, 10000 * g.restarts).unref?.();
  });
  const started = Date.now();
  while (g.proc === proc && Date.now() - started < START_TIMEOUT_MS) {
    if (await healthy()) {
      g.phase = 'running';
      g.restarts = 0;
      log('INFO', `gateway: LiteLLM listening on ${GATEWAY_URL}`);
      return;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (g.proc === proc && g.phase !== 'running') {
    g.phase = 'error';
    g.error = 'LiteLLM ne répond pas après 5 minutes.';
    log('WARN', `gateway: ${g.error}`);
  }
}

/** Start (or restart with a new config). `roles`: { main: {model, apiKey, apiBase, apiVersion}, fast: … } */
export function start(roles) {
  stop();
  g.wanted = roles;
  g.restarts = 0;
  launch().catch((e) => { g.phase = 'error'; g.error = e.message; });
}

export function stop() {
  g.wanted = null;
  const p = g.proc;
  g.proc = null;
  if (p) { try { p.kill('SIGTERM'); } catch {} }
  if (!g.installing) g.phase = 'off';
}
