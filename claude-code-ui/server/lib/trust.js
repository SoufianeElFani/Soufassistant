/*
 * The "confiance" (trust) permission mode (1.10): three plain rules instead of
 * a prompt per tool call.
 *
 *   read      reading files, the house, the web, past conversations — allowed
 *   write     creating / changing files in the workspace or /tmp — allowed
 *             (every file-tool change can be undone from Changes)
 *   act       anything that sends, publishes, deletes or acts on the house
 *             (ha-tools call / reload, rm, git push, WhatsApp, publishing…) —
 *             always asked, as in "ask" mode
 *
 * `classify(toolName, input, ctx)` → 'allow' | 'ask'. Pure: the workspace root
 * comes in `ctx`. A shell command is allowed only when no part of it matches a
 * known side effect; anything unrecognised that writes outside the workspace
 * (an output redirect, tee) is asked about.
 */
import path from 'path';

const READ_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'WebFetch', 'WebSearch', 'TodoWrite', 'Task', 'Agent', 'Skill',
  'BashOutput', 'ExitPlanMode', 'ListMcpResourcesTool', 'ReadMcpResourceTool', 'NotebookRead']);
const EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

// The app's own tools that only read or only add to its own lists / the workspace.
const SAFE_MCP = /^mcp__soufassistant__(generate_image|list_published_apps|search_conversations|read_conversation|followup_\w+|client_file_\w+|offer_\w+|profile_\w+|dutch_\w+|gas_meter_set|browser_(open|snapshot|screenshot|scroll|back|close)|gmail_(search|read)|calendar_events)$/;
// …and the ones that reach outside: always asked.
const ACT_MCP = /^mcp__soufassistant__(send_whatsapp\w*|publish_app|gmail_create_draft|calendar_create_event|browser_(click|type|press|select))$/;

// Shell side effects that always need a yes.
const ACT_SHELL = [
  /\bha-tools\s+(call|reload|fire-event|restart)\b/, /\bha-tools\s+lovelace\s+(save|create|delete)\b/, /\bha-tools\s+automation\s+\S+\s+--(apply|write|delete)\b/,
  /(^|[;&|]\s*|\s)ha\s+\w+/, /\bcurl\b[^|;&]*\s-X\s*(POST|PUT|DELETE|PATCH)\b/i, /\bcurl\b[^|;&]*\s(-d|--data\S*|-F|--form)\s/,
  /\bwget\b[^|;&]*--post/, /(^|[\s;&|(])(rm|rmdir|shred|unlink|chmod|chown|kill|pkill|killall|reboot|shutdown|poweroff|mkfs\S*|dd)\s/,
  /\bgit\s+(push|reset|clean|checkout\s+--|rebase|commit)\b/, /\b(apt|apt-get|apk|pip3?|npm|yarn)\s+(install|remove|uninstall|add|upgrade)\b/,
  /\b(sudo|su|systemctl|service|docker|crontab|ssh|scp|rsync|smbclient|mail|sendmail)\b/, /\bdrive-sync\.sh\b/, /\brclone\b/,
  /\bmv\s/,
];

function inside(p, roots) {
  if (!p) return false;
  const abs = path.resolve(String(p));
  return roots.some((r) => abs === r || abs.startsWith(r.endsWith('/') ? r : `${r}/`));
}

/** Where a shell command writes with `>`, `>>` or `tee`: the targets, for the workspace check. */
export function shellWriteTargets(cmd) {
  const out = [];
  for (const m of String(cmd).matchAll(/(?:^|[^<>&\d])>>?\s*("[^"]+"|'[^']+'|[^\s;&|]+)/g)) out.push(m[1].replace(/^["']|["']$/g, ''));
  for (const m of String(cmd).matchAll(/\btee\s+(?:-a\s+)?("[^"]+"|'[^']+'|[^\s;&|]+)/g)) out.push(m[1].replace(/^["']|["']$/g, ''));
  return out.filter((t) => t !== '/dev/null' && !/^&\d$/.test(t));
}

export function classify(toolName, input = {}, { workspace = '/data/workspace', extra = [] } = {}) {
  const roots = [workspace, '/tmp', ...extra].filter(Boolean).map((r) => path.resolve(r));
  if (READ_TOOLS.has(toolName)) return 'allow';
  if (EDIT_TOOLS.has(toolName)) return inside(input.file_path || input.notebook_path, roots) ? 'allow' : 'ask';
  if (SAFE_MCP.test(toolName)) return 'allow';
  if (ACT_MCP.test(toolName)) return 'ask';
  if (toolName === 'Bash') {
    const cmd = String(input.command || '');
    if (ACT_SHELL.some((re) => re.test(cmd))) return 'ask';
    if (shellWriteTargets(cmd).some((t) => !inside(t, roots))) return 'ask';
    return 'allow';
  }
  if (toolName === 'KillShell') return 'allow';
  return 'ask';
}

/** The rules, as the Settings panel shows them. */
export const RULES = [
  { id: 'read', label: 'Lire', desc: 'Fichiers, maison, web, conversations passées', decision: 'toujours' },
  { id: 'write', label: 'Créer et modifier dans l\'espace de travail', desc: 'Annulable depuis Modifications', decision: 'toujours' },
  { id: 'act', label: 'Envoyer, publier, supprimer, agir sur la maison', desc: 'ha-tools call/reload, rm, git push, WhatsApp, publication…', decision: 'me demander' },
];
