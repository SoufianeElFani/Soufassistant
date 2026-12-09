/*
 * The assistant's own tools as a standard MCP server — Hub › Modèle.
 *
 * In a run, follow-ups, client fiches, the offers memory, the Dutch notebook
 * and recall over past conversations are an in-process server only Claude
 * Code can reach (internal-tools.js). This exposes the same tools over MCP's
 * Streamable HTTP transport, so any other agent — GitHub Copilot in VS Code,
 * Codex, Gemini CLI, ChatGPT connectors, an engine that replaces this one —
 * keeps the same data and the same working rules (sent as the server's
 * `instructions`).
 *
 * Off by default. When on, it listens on its own port (MCP_PORT, 7682) with a
 * bearer token, separate from the ingress port. Inside the container it is
 * reachable at once; from the network only if the port is opened in the app's
 * Network settings. Stateless: each request gets a fresh server, so nothing
 * leaks between callers.
 *
 * Only the data layer is exposed: no browser, mail, WhatsApp, publishing or
 * Home Assistant writes — those stay behind this app's permission prompts.
 * Fiches are read-only here, as in any conversation without the shield.
 */
import { createServer } from 'http';
import { chmodSync, readFileSync } from 'fs';
import { randomBytes, timingSafeEqual, webcrypto } from 'crypto';
import express from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { MCP_FILE, MCP_PORT } from './config.js';
import { writeFileAtomic } from './atomic.js';
import { managerTools, managerPrompt } from './manager.js';
import { recallTools } from './internal-tools.js';
import { log } from './log.js';

// The MCP SDK uses the global Web Crypto object, which Node 18 (Debian's,
// the server's runtime) only has behind a flag.
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const s = { enabled: false, token: '', server: null };

function persist() {
  writeFileAtomic(MCP_FILE, JSON.stringify({ enabled: s.enabled, token: s.token }, null, 2));
  try { chmodSync(MCP_FILE, 0o600); } catch {}
}

export function load() {
  try { Object.assign(s, JSON.parse(readFileSync(MCP_FILE, 'utf8'))); } catch {}
  if (s.enabled) listen();
}

export const status = () => ({ enabled: s.enabled, token: s.token, port: MCP_PORT, path: '/mcp', listening: !!s.server?.listening });

export function setEnabled(on) {
  s.enabled = !!on;
  if (s.enabled && !s.token) s.token = randomBytes(24).toString('base64url');
  persist();
  if (s.enabled) listen(); else close();
  return { ok: true, ...status() };
}

export function rotateToken() {
  s.token = randomBytes(24).toString('base64url');
  persist();
  return { ok: true, ...status() };
}

/** The tools behind the door: the data layer only. */
export function exposedTools() {
  const ctx = { key: () => 'mcp', confidential: false, reveal: false };
  return [...managerTools(ctx), ...recallTools(ctx)];
}

function buildServer() {
  const server = new McpServer({ name: 'soufassistant', version: '1.0.0' }, { instructions: managerPrompt() });
  for (const t of exposedTools()) {
    server.registerTool(t.name, { description: t.description, inputSchema: t.inputSchema }, (args, extra) => t.handler(args, extra));
  }
  return server;
}

function authorized(req) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  if (!m || !s.token) return false;
  const a = Buffer.from(m[1].trim());
  const b = Buffer.from(s.token);
  return a.length === b.length && timingSafeEqual(a, b);
}

function app() {
  const a = express();
  a.use(express.json({ limit: '4mb' }));
  a.all('/mcp', async (req, res) => {
    if (!s.enabled) return res.status(503).json({ error: 'MCP server is off' });
    if (!authorized(req)) return res.status(401).json({ error: 'unauthorized' });
    if (req.method !== 'POST') return res.status(405).set('Allow', 'POST').json({ error: 'stateless server: POST only' });
    const server = buildServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close().catch(() => {}); server.close().catch(() => {}); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      log('WARN', `mcp: ${e.message}`);
      if (!res.headersSent) res.status(500).json({ error: e.message });
    }
  });
  a.use((_req, res) => res.status(404).json({ error: 'not found — the MCP endpoint is /mcp' }));
  return a;
}

function listen() {
  if (s.server) return;
  const srv = createServer(app());
  s.server = srv;
  srv.on('error', (e) => { log('WARN', `mcp: cannot listen on ${MCP_PORT}: ${e.message}`); if (s.server === srv) s.server = null; });
  srv.listen(MCP_PORT, '0.0.0.0', () => log('INFO', `mcp: standard MCP server on port ${MCP_PORT} (/mcp)`));
}

function close() {
  const srv = s.server;
  s.server = null;
  if (srv) srv.close();
}
