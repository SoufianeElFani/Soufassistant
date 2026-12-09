/*
 * Model independence end to end (1.11.0): Hub › Modèle switches the provider
 * for every query and for the model picker, needs no Claude sign-in, exposes
 * the data layer as a standard MCP server, and runs the portability test.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { startServer } from '../helpers/server-harness.mjs';

const freePort = () => new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

describe('Hub › Modèle', () => {
  let h, mcpPort;
  const get = (u) => fetch(`${h.baseUrl}${u}`).then((r) => r.json());
  const post = (u, b) => fetch(`${h.baseUrl}${u}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
  const rpc = (body, token) => fetch(`http://127.0.0.1:${mcpPort}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...body }),
  });

  before(async () => {
    mcpPort = await freePort();
    h = await startServer({ subscription: false, env: { MCP_PORT: String(mcpPort), GATEWAY_SETUP: '/nonexistent-setup.sh' } });
  });
  after(async () => { await h.stop(); });

  test('without a Claude sign-in, another provider makes the app usable', async () => {
    const c = await h.connect();
    const first = await c.waitFor('auth_status');
    assert.equal(first.authenticated, false);
    const v = await post('/api/provider', { kind: 'anthropic', preset: 'openrouter', baseUrl: 'https://openrouter.ai/api', apiKey: 'sk-or-xyz',
      roles: { main: { model: 'google/gemini-2.5-pro' }, fast: { model: 'google/gemini-2.5-flash' } } });
    assert.equal(v.active, true);
    assert.equal(v.hasKey, true);
    const auth = await c.waitFor((m) => m.type === 'auth_status' && m.authenticated);
    assert.ok(auth);
    const models = await c.waitFor((m) => m.type === 'models' && m.models?.length);
    assert.deepEqual(models.models.map((m) => m.value), ['google/gemini-2.5-pro', 'google/gemini-2.5-flash']);
  });

  test('a chat turn goes to the provider, a remembered Claude model mapped onto it', async () => {
    const c = await h.connect();
    await c.waitFor('history');
    c.send({ type: 'prompt', text: 'bonjour', model: 'claude-opus-5-5', permissionMode: 'bypass' });
    const rec = await h.waitForRecord((r) => r.kind === 'query' && r.prompt === 'bonjour');
    assert.equal(rec.options.baseUrl, 'https://openrouter.ai/api');
    assert.equal(rec.options.model, 'google/gemini-2.5-pro');
    assert.equal(rec.options.envModel, 'google/gemini-2.5-pro');
  });

  test('the standard MCP server: off, then on with a token, serving the data layer', async () => {
    await assert.rejects(rpc({ method: 'tools/list' }), 'nothing listens while it is off');
    const on = await post('/api/mcp-server', { enabled: true });
    assert.equal(on.enabled, true);
    assert.ok(on.token.length > 20);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal((await rpc({ method: 'tools/list' })).status, 401);
    assert.equal((await rpc({ method: 'tools/list' }, 'wrong')).status, 401);

    const init = await rpc({ method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }, on.token);
    const raw = await init.text();
    let hello; try { hello = JSON.parse(raw); } catch { assert.fail(`not JSON (${init.status}): ${raw.slice(0, 300)}`); }
    assert.ok(hello.result, raw.slice(0, 300));
    assert.match(hello.result.instructions, /Suivis/, 'the working rules travel with the tools');

    const list = await (await rpc({ method: 'tools/list' }, on.token)).json();
    const names = list.result.tools.map((t) => t.name);
    for (const n of ['followup_add', 'followup_list', 'offer_search', 'dutch_note', 'search_conversations']) assert.ok(names.includes(n), n);
    assert.ok(!names.some((n) => /browser|gmail|whatsapp|publish|gas_meter/.test(n)), 'only the data layer');

    const call = await (await rpc({ method: 'tools/call', params: { name: 'followup_add', arguments: { kind: 'todo', title: 'Envoyer le chiffrage', who: 'Client Alpha' } } }, on.token)).json();
    assert.ok(!call.result?.isError, JSON.stringify(call));
    assert.ok(JSON.stringify(h.readData('followups.json')).includes('Envoyer le chiffrage'));

    const rotated = await post('/api/mcp-server', { rotate: true });
    assert.notEqual(rotated.token, on.token);
    assert.equal((await rpc({ method: 'tools/list' }, on.token)).status, 401);
    await post('/api/mcp-server', { enabled: false });
  });

  test('the portability test runs five checks on the active provider and keeps the report', async () => {
    const c = await h.connect();
    const r = await post('/api/provider/test', {});
    assert.equal(r.ok, true);
    await c.waitFor('portability_done', { timeout: 30000 });
    const v = await get('/api/provider');
    assert.equal(v.portability.running, false);
    assert.equal(v.portability.report.total, 5);
    assert.match(v.portability.report.provider, /openrouter/);
    assert.deepEqual(v.portability.report.results.map((x) => x.id), ['reply', 'file', 'ha', 'tools', 'skill']);
    assert.ok(h.readData('portability.json'));
    const recs = h.records('query').filter((q) => /PRÊT|ha-tools state sun|search_conversations/.test(q.prompt));
    assert.ok(recs.length >= 3 && recs.every((q) => q.options.baseUrl === 'https://openrouter.ai/api'));
  });

  test('back to Claude: the picker is reset and queries go to Anthropic again', async () => {
    const c = await h.connect();
    await c.waitFor('history');
    await post('/api/provider', { kind: 'claude' });
    const reset = await c.waitFor((m) => m.type === 'models' && m.reset);
    assert.deepEqual(reset.models, []);
    c.send({ type: 'prompt', text: 'retour', model: 'claude-opus-5-5', permissionMode: 'bypass' });
    const rec = await h.waitForRecord((x) => x.kind === 'query' && x.prompt === 'retour');
    assert.equal(rec.options.baseUrl, null);
    assert.equal(rec.options.model, 'claude-opus-5-5');
  });
});
