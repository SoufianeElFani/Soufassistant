/*
 * The one door to the agent engine.
 *
 * Every module that runs the agent or declares a tool imports from here, never
 * from '@anthropic-ai/claude-agent-sdk' directly. Two reasons:
 *
 *   - the model provider (provider.js) applies to every call — a chat turn, a
 *     scheduled task, a title, Assist — without any caller knowing about it;
 *   - if the engine itself ever has to change (an open-source agent instead of
 *     Claude Code), this file is the seam: the rest of the server only relies on
 *     query() yielding the SDK's event shapes, tool(), createSdkMcpServer() and
 *     forkSession().
 */
import * as sdk from '@anthropic-ai/claude-agent-sdk';
import { providerEnv, mapModel } from './provider.js';

export const ENGINE = 'claude-agent-sdk';
export const tool = sdk.tool;
export const createSdkMcpServer = sdk.createSdkMcpServer;
export const forkSession = (...args) => sdk.forkSession(...args);

/** sdk.query(), with the active provider's environment and model mapping. */
export function query({ prompt, options = {} }) {
  const extra = providerEnv();
  const opts = Object.keys(extra).length ? { ...options, env: { ...(options.env || process.env), ...extra } } : { ...options };
  if (opts.model) opts.model = mapModel(opts.model);
  return sdk.query({ prompt, options: opts });
}

export { mapModel };
