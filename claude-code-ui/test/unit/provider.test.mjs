/*
 * Model independence (1.11.0): the provider switch (provider.js), the one door
 * to the engine (engine.js) and the LiteLLM gateway's config (gateway.js).
 */
import { register } from 'node:module';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

register(new URL('../helpers/sdk-hooks.mjs', import.meta.url));
const data = mkdtempSync(path.join(os.tmpdir(), 'provider-test-'));
process.env.DATA_DIR = data;
process.env.HOME = data;
process.env.GATEWAY_DIR = path.join(data, 'litellm');
// No real install in a unit test: the setup script "fails" at once.
process.env.GATEWAY_SETUP = '/nonexistent-setup.sh';

const provider = await import('../../server/lib/provider.js');
const { gatewayConfig } = await import('../../server/lib/gateway.js');

describe('on Claude (the default)', () => {
  test('nothing changes: no environment, models pass through, no catalog', () => {
    provider.load();
    assert.equal(provider.active(), false);
    assert.deepEqual(provider.providerEnv(), {});
    assert.equal(provider.mapModel('claude-opus-5-5'), 'claude-opus-5-5');
    assert.equal(provider.mapModel('haiku'), 'haiku');
    assert.equal(provider.catalog(), null);
  });
});

describe('an Anthropic-compatible provider (OpenRouter)', () => {
  test('save validates, keeps the key private and on disk 0600', () => {
    assert.throws(() => provider.save({ kind: 'anthropic', preset: 'openrouter', baseUrl: 'ftp://x', roles: { main: { model: 'm' } } }), /http/);
    assert.throws(() => provider.save({ kind: 'anthropic', preset: 'openrouter', baseUrl: 'https://openrouter.ai/api' }), /principal/);
    const v = provider.save({ kind: 'anthropic', preset: 'openrouter', baseUrl: 'https://openrouter.ai/api/', apiKey: 'sk-or-secret-1234',
      roles: { main: { model: 'google/gemini-2.5-pro' }, fast: { model: 'google/gemini-2.5-flash' } } });
    assert.equal(v.active, true);
    assert.equal(v.baseUrl, 'https://openrouter.ai/api');
    assert.equal(v.keyTail, '…1234');
    assert.ok(!JSON.stringify(v).includes('sk-or-secret'), 'the key never goes to the browser');
    assert.equal(statSync(path.join(data, 'model-provider.json')).mode & 0o777, 0o600);
  });

  test('an empty key on a later save keeps the stored one', () => {
    provider.save({ kind: 'anthropic', preset: 'openrouter', baseUrl: 'https://openrouter.ai/api', apiKey: '',
      roles: { main: { model: 'google/gemini-2.5-pro' }, fast: { model: 'google/gemini-2.5-flash' } } });
    assert.equal(provider.providerEnv().ANTHROPIC_AUTH_TOKEN, 'sk-or-secret-1234');
  });

  test('the CLI is pointed at it, with roles for every alias and no Anthropic key', () => {
    const env = provider.providerEnv();
    assert.equal(env.ANTHROPIC_BASE_URL, 'https://openrouter.ai/api');
    assert.equal(env.ANTHROPIC_API_KEY, '');
    assert.equal(env.ANTHROPIC_MODEL, 'google/gemini-2.5-pro');
    assert.equal(env.ANTHROPIC_DEFAULT_SONNET_MODEL, 'google/gemini-2.5-pro');
    assert.equal(env.ANTHROPIC_DEFAULT_HAIKU_MODEL, 'google/gemini-2.5-flash');
    assert.equal(env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, '1');
    assert.equal(env.CLAUDE_CODE_MAX_CONTEXT_TOKENS, undefined, 'no window given: the CLI default');
  });

  test('a context window, when given, reaches the CLI', () => {
    provider.save({ kind: 'anthropic', preset: 'deepseek', baseUrl: 'https://api.deepseek.com/anthropic', apiKey: 'k', contextTokens: '128000', roles: { main: { model: 'deepseek-chat' } } });
    assert.equal(provider.providerEnv().CLAUDE_CODE_MAX_CONTEXT_TOKENS, '128000');
    provider.save({ kind: 'anthropic', preset: 'openrouter', baseUrl: 'https://openrouter.ai/api', apiKey: 'sk-or-secret-1234', contextTokens: '12',
      roles: { main: { model: 'google/gemini-2.5-pro' }, fast: { model: 'google/gemini-2.5-flash' } } });
    assert.equal(provider.providerEnv().CLAUDE_CODE_MAX_CONTEXT_TOKENS, undefined, 'nonsense is ignored');
  });

  test('Claude ids and aliases map onto the roles; its own ids pass through', () => {
    assert.equal(provider.mapModel('claude-opus-5-5'), 'google/gemini-2.5-pro');
    assert.equal(provider.mapModel('sonnet'), 'google/gemini-2.5-pro');
    assert.equal(provider.mapModel('haiku'), 'google/gemini-2.5-flash');
    assert.equal(provider.mapModel('claude-haiku-5-5'), 'google/gemini-2.5-flash');
    assert.equal(provider.mapModel('qwen/qwen3-coder:free'), 'qwen/qwen3-coder:free');
    assert.deepEqual(provider.catalog().map((m) => m.value), ['google/gemini-2.5-pro', 'google/gemini-2.5-flash']);
  });

  test('the switch survives a restart', () => {
    provider.load();
    assert.equal(provider.active(), true);
    assert.match(provider.describe(), /openrouter · google\/gemini-2.5-pro/);
  });
});

describe('the engine door', () => {
  test('every server module reaches the SDK through engine.js only', () => {
    const dir = new URL('../../server/lib/', import.meta.url);
    const direct = readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'engine.js')
      .filter((f) => /from '@anthropic-ai\/claude-agent-sdk'/.test(readFileSync(new URL(f, dir), 'utf8')));
    assert.deepEqual(direct, []);
  });

  test('query() carries the provider environment and the mapped model', async () => {
    const { query } = await import('../../server/lib/engine.js');
    let seen = null;
    // The stub records nothing here (no STUB_SDK_RECORD); read what it was given through init.
    const q = query({ prompt: 'x', options: { model: 'claude-opus-5-5', env: { KEEP: '1' } } });
    for await (const ev of q) { if (ev.type === 'system') { seen = ev.model; break; } }
    assert.equal(seen, 'google/gemini-2.5-pro');
  });
});

describe('the LiteLLM gateway', () => {
  test('its config names two roles, keeps keys out of the file and drops unsupported params', () => {
    const c = gatewayConfig({
      main: { model: 'azure/gpt-5', apiKey: 'k1', apiBase: 'https://x.openai.azure.com', apiVersion: '2025-04-01-preview' },
      fast: { model: 'gemini/gemini-2.5-flash', apiKey: 'k2' },
    });
    assert.deepEqual(c.model_list.map((m) => m.model_name), ['main', 'fast']);
    assert.equal(c.model_list[0].litellm_params.api_key, 'os.environ/SOUF_LLM_KEY_MAIN');
    assert.equal(c.model_list[0].litellm_params.api_version, '2025-04-01-preview');
    assert.ok(!JSON.stringify(c).includes('k1'));
    assert.equal(c.litellm_settings.drop_params, true);
    assert.equal(c.litellm_settings.use_chat_completions_url_for_anthropic_messages, true);
  });

  test('a LiteLLM provider points the CLI at the local gateway with its own key', () => {
    provider.save({ kind: 'litellm', preset: 'gemini', apiKey: 'AIza-secret', roles: { main: { model: 'gemini/gemini-2.5-pro' }, fast: { model: '' } } });
    const env = provider.providerEnv();
    assert.match(env.ANTHROPIC_BASE_URL, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.match(env.ANTHROPIC_AUTH_TOKEN, /^sk-[0-9a-f]{48}$/);
    assert.equal(env.ANTHROPIC_MODEL, 'main');
    // No fast model of its own: the gateway's `fast` role is given the main one (provider.js apply()).
    assert.equal(env.ANTHROPIC_DEFAULT_HAIKU_MODEL, 'fast');
    assert.equal(provider.mapModel('claude-sonnet-5-5'), 'main');
  });

  test('back to Claude clears everything', () => {
    const v = provider.save({ kind: 'claude' });
    assert.equal(v.active, false);
    assert.deepEqual(provider.providerEnv(), {});
  });
});
